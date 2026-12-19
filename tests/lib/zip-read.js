// A strict reader for the STORE-only zips assets/js/zip-store.js writes, for the tests (tests/zip-store.test.mjs and
// tests/photos-export.browser.js). It walks the end-of-central-directory record, every central directory entry and the
// local header each one points to, checks that the two agree, and returns the entries with their bytes. It throws on
// anything malformed. CRCs are checked against crcFn (zlib.crc32 when this Node has it, else a reference table).
"use strict";
const zlib = require("zlib");
let REF = null;
function refCrc32(buf) {
  if (!REF) { REF = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; REF[n] = c >>> 0; } }
  let x = 0xffffffff; for (const b of buf) x = REF[(x ^ b) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0;
}
const crcFn = typeof zlib.crc32 === "function" ? (b) => zlib.crc32(b) >>> 0 : refCrc32;
const fail = (m) => { throw new Error("zip: " + m); };

function readZip(input) {
  const buf = Buffer.from(input);
  if (buf.length < 22) fail("too short");
  const eocd = buf.length - 22;   // the writer adds no comment, so the record is the last 22 bytes
  if (buf.readUInt32LE(eocd) !== 0x06054b50) fail("no end-of-central-directory record at the end");
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0) fail("multi-disk fields are not 0");
  const onDisk = buf.readUInt16LE(eocd + 8), total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12), cdStart = buf.readUInt32LE(eocd + 16);
  if (onDisk !== total) fail("entry counts differ");
  if (cdStart + cdSize !== eocd) fail("central directory does not end where the end record starts");
  const entries = []; let at = cdStart, expectLocal = 0;
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) fail("central entry " + i + " has a bad signature");
    const c = {
      made: buf.readUInt16LE(at + 4), need: buf.readUInt16LE(at + 6), flags: buf.readUInt16LE(at + 8), method: buf.readUInt16LE(at + 10),
      time: buf.readUInt16LE(at + 12), date: buf.readUInt16LE(at + 14), crc: buf.readUInt32LE(at + 16),
      csize: buf.readUInt32LE(at + 20), size: buf.readUInt32LE(at + 24), nlen: buf.readUInt16LE(at + 28),
      xlen: buf.readUInt16LE(at + 30), clen: buf.readUInt16LE(at + 32), local: buf.readUInt32LE(at + 42),
    };
    const nameBytes = buf.subarray(at + 46, at + 46 + c.nlen);
    at += 46 + c.nlen + c.xlen + c.clen;
    if (c.method !== 0) fail("entry " + i + " is not stored");
    if (c.csize !== c.size) fail("entry " + i + " sizes differ");
    if (c.local !== expectLocal) fail("entry " + i + " local header is not where the previous entry ended");
    const L = c.local;
    if (buf.readUInt32LE(L) !== 0x04034b50) fail("entry " + i + " local header has a bad signature");
    const l = { need: buf.readUInt16LE(L + 4), flags: buf.readUInt16LE(L + 6), method: buf.readUInt16LE(L + 8), time: buf.readUInt16LE(L + 10),
      date: buf.readUInt16LE(L + 12), crc: buf.readUInt32LE(L + 14), csize: buf.readUInt32LE(L + 18), size: buf.readUInt32LE(L + 22),
      nlen: buf.readUInt16LE(L + 26), xlen: buf.readUInt16LE(L + 28) };
    for (const k of ["need", "flags", "method", "time", "date", "crc", "csize", "size", "nlen"]) if (l[k] !== c[k]) fail("entry " + i + " local and central " + k + " differ");
    if (!buf.subarray(L + 30, L + 30 + l.nlen).equals(nameBytes)) fail("entry " + i + " local and central names differ");
    const start = L + 30 + l.nlen + l.xlen, data = buf.subarray(start, start + c.size);
    if (data.length !== c.size) fail("entry " + i + " data runs past the end");
    if (crcFn(data) !== c.crc) fail("entry " + i + " CRC32 does not match its bytes");
    expectLocal = start + c.size;
    const utf8 = !!(c.flags & 0x0800);
    entries.push({ name: nameBytes.toString(utf8 ? "utf8" : "latin1"), utf8, flags: c.flags, data: Buffer.from(data), crc: c.crc, time: c.time, date: c.date,
      when: { year: 1980 + (c.date >> 9), month: (c.date >> 5) & 15, day: c.date & 31, hour: c.time >> 11, minute: (c.time >> 5) & 63, second: (c.time & 31) * 2 } });
  }
  if (at !== eocd) fail("central directory size does not match its entries");
  if (expectLocal !== cdStart) fail("data between the last entry and the central directory");
  return entries;
}
module.exports = { readZip, crcFn, refCrc32, nativeCrc: typeof zlib.crc32 === "function" };
