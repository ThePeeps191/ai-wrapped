// AI Wrapped: decodes zstd files, including ones made of many appended frames
// (Node's built-in decoder stops after the first frame). Needs Node 22.15+ or 23.8+.
import zlib from 'node:zlib';

export const hasZstd = typeof zlib.zstdDecompressSync === 'function';

export function zstdAll(buf) {
  if (!hasZstd) throw new Error('this Node has no zstd support (needs Node 22.15 or newer)');
  const out = []; let p = 0;
  while (p + 4 <= buf.length) {
    const magic = buf.readUInt32LE(p);
    if ((magic & 0xFFFFFFF0) === 0x184D2A50) { p += 8 + buf.readUInt32LE(p + 4); continue; } // skippable frame
    if (magic !== 0xFD2FB528) break;
    const start = p; const fhd = buf[p + 4]; p += 5;
    const fcsFlag = fhd >> 6, single = (fhd >> 5) & 1, checksum = (fhd >> 2) & 1, dictFlag = fhd & 3;
    if (!single) p += 1;
    p += [0, 1, 2, 4][dictFlag];
    p += [single ? 1 : 0, 2, 4, 8][fcsFlag];
    for (;;) {
      if (p + 3 > buf.length) { p = buf.length; break; }
      const h = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16); p += 3;
      const last = h & 1, type = (h >> 1) & 3, size = h >>> 3;
      p += type === 1 ? 1 : size;
      if (last) break;
    }
    if (checksum) p += 4;
    try { out.push(zlib.zstdDecompressSync(buf.subarray(start, Math.min(p, buf.length)))); } catch { break; } // a frame still being written
  }
  return Buffer.concat(out);
}
