// Minimal ZIP reader (stored + deflate entries, no zip64) for the NIH bulk export. No dependencies.
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

export function openZip(path) {
  const buf = readFileSync(path);
  // End of central directory record: signature 0x06054b50, within the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("zip: end of central directory not found (truncated download?)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("zip: bad central directory entry");
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    entries.push({ name, method, crc, csize, usize, local });
    p += 46 + nlen + xlen + clen;
  }
  return {
    entries: entries.filter((e) => !e.name.endsWith("/")),
    read(entry) {
      const l = entry.local;
      if (buf.readUInt32LE(l) !== 0x04034b50) throw new Error("zip: bad local header for " + entry.name);
      const start = l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28);
      const data = buf.subarray(start, start + entry.csize);
      const out = entry.method === 0 ? data : entry.method === 8 ? inflateRawSync(data) : null;
      if (!out) throw new Error("zip: unsupported compression method " + entry.method);
      if (out.length !== entry.usize) throw new Error("zip: size mismatch for " + entry.name);
      return out;
    }
  };
}
