/** How large a picture is once opened, from its first bytes, without opening it. A tiny file can hold a picture big enough to use up all the memory. */

const MAX_PIXELS = 25_000_000, MAX_SIDE = 12_000; // the app's own copies are far smaller
type Kind = "jpg" | "png" | "webp";

export function pictureSize(bytes: Uint8Array, kind: Kind): [width: number, height: number] | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (kind === "png") return b.toString("latin1", 12, 16) === "IHDR" ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
    if (kind === "webp") {
      const form = b.toString("latin1", 12, 16);
      if (form === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
      if (form === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      if (form === "VP8L") { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
      return null;
    }
    // A JPEG is a row of blocks, each saying how long it is. One of them holds the size.
    for (let at = 2; at < b.length;) {
      if (b[at] !== 0xff) return null;
      const mark = b[at + 1];
      if (mark === 0xff) { at++; continue; }
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
      const length = b.readUInt16BE(at + 2);
      if (length < 2) return null;
      at += 2 + length;
    }
  } catch { /* it ends before it says */ }
  return null;
}

/** True for a picture that's too large, or won't say how large it is. */
export function tooDetailed(bytes: Uint8Array, kind: Kind) {
  const [width, height] = pictureSize(bytes, kind) ?? [0, 0];
  return width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS;
}
