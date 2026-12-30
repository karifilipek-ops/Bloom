// Unit tests (node, no browser) for the STORE-only zip writer assets/js/zip-store.js (window.BMZip), used by
// "Download all photos" on /progress-photos/. Each zip is read back by an in-test parser of the central directory and
// the local headers (tests/lib/zip-read.js: CRC32 against zlib.crc32, or a reference table on older Node), and by
// `unzip -t` when it is installed.
//   node tests/zip-store.test.mjs
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { readZip, refCrc32, nativeCrc } = require("./lib/zip-read.js");
const zlib = require("zlib");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const SRC = path.join(ROOT, "assets/js/zip-store.js");
const Z = require(SRC);
// the same file as the page loads it (no module): it sets window.BMZip
const win = {}; vm.runInContext(readFileSync(SRC, "utf8"), vm.createContext({ self: win, TextEncoder, Uint8Array, Uint32Array, DataView, Date, Math, Error, String }));
const bytes = (zip) => Buffer.concat(zip.map((u) => Buffer.from(u.buffer, u.byteOffset, u.length)));
const UNZIP = spawnSync("unzip", ["-v"], { encoding: "utf8" }).status === 0;
const tmp = mkdtempSync(path.join(os.tmpdir(), "zip-store-"));
function unzipT(buf, tag) {
  const f = path.join(tmp, tag + ".zip"); writeFileSync(f, buf);
  const r = spawnSync("unzip", ["-t", f], { encoding: "utf8" });
  return { ok: r.status === 0 && /No errors detected/.test(r.stdout), out: (r.stdout + r.stderr).trim().split("\n").slice(-1)[0] };
}

console.log("1. The file loads as a browser script (window.BMZip) and as a module");
ok(win.BMZip && typeof win.BMZip.writer === "function" && typeof Z.writer === "function", "BMZip.writer exists both ways");
ok(readFileSync(SRC, "utf8").split("\n").length <= 100, "zip-store.js stays small (" + readFileSync(SRC, "utf8").split("\n").length + " lines)");

console.log("2. CRC32");
const samples = [Buffer.alloc(0), Buffer.from("123456789"), Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 31 + 7) & 255))];
ok(Z.crc32(Buffer.from("123456789")) === 0xcbf43926, "crc32('123456789') is the standard check value cbf43926");
ok(samples.every((s) => Z.crc32(s) === refCrc32(s)), "crc32 equals the reference table for empty, short and 70 kB inputs");
if (nativeCrc) ok(samples.every((s) => Z.crc32(s) === (zlib.crc32(s) >>> 0)), "crc32 equals zlib.crc32 for the same inputs");

console.log("3. A zip with an empty file, binary data and a UTF-8 name");
const bin = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) & 255));
const when = new Date(2026, 11, 19, 14, 37, 58);   // local time
const list = [
  ["empty.txt", new Uint8Array(0)],
  ["progress-2026-12-01-front.jpg", new Uint8Array(bin)],
  ["fotos/año-ñandú-照片-💪.jpg", new Uint8Array(Buffer.from("héllo wörld"))],
];
const w = Z.writer(); list.forEach(([n, d]) => w.add(n, d, when));
const zip = bytes(w.finish());
let entries = null, err = "";
try { entries = readZip(zip); } catch (e) { err = e.message; }
ok(!!entries, "the parser accepts it: end record, central directory and local headers agree, every CRC32 matches" + (err ? " (" + err + ")" : ""));
entries = entries || [];
ok(entries.length === 3 && entries.map((e) => e.name).join("|") === list.map((l) => l[0]).join("|"), "3 entries, names in order: " + entries.map((e) => e.name).join(", "));
ok(entries.every((e, i) => e.data.equals(Buffer.from(list[i][1]))), "each entry's bytes are exactly the bytes added (empty, 5,000 binary bytes, UTF-8 text)");
ok(entries.every((e) => e.utf8 && e.flags === 0x0800), "every entry has the UTF-8 name flag (bit 11) and no other flag");
ok(entries[2].name === "fotos/año-ñandú-照片-💪.jpg", "the UTF-8 name reads back exactly");
const wh = entries[0] && entries[0].when;
ok(entries.every((e) => e.when.year === 2026 && e.when.month === 12 && e.when.day === 19 && e.when.hour === 14 && e.when.minute === 37 && e.when.second === 58),
  "DOS date and time fields hold the local 2026-12-19 14:37:58 (" + JSON.stringify(wh) + ")");
ok(entries[0] && entries[0].date === (((2026 - 1980) << 9) | (12 << 5) | 19) && entries[0].time === ((14 << 11) | (37 << 5) | 29), "the raw fields: date = (year-1980)<<9 | month<<5 | day, time = h<<11 | m<<5 | s/2");
if (UNZIP) { const u = unzipT(zip, "mixed"); ok(u.ok, "unzip -t finds no errors (" + u.out + ")"); }
else console.log("  (unzip is not installed: only the in-test parser checked it)");

console.log("4. Edge cases");
{
  const e0 = Z.writer().finish(), b0 = bytes(e0);
  let n = -1; try { n = readZip(b0).length; } catch (e) { n = e.message; }
  ok(b0.length === 22 && n === 0, "an empty zip is just the 22-byte end record and reads as 0 entries");
  if (UNZIP) { const r = spawnSync("unzip", ["-t", (writeFileSync(path.join(tmp, "e.zip"), b0), path.join(tmp, "e.zip"))], { encoding: "utf8" }); ok(/empty/i.test(r.stdout + r.stderr) || r.status === 0, "unzip recognises the empty zip (" + (r.stdout + r.stderr).trim().split("\n").pop() + ")"); }
  const d = Z.dosTime(new Date(1975, 0, 1)), d2 = Z.dosTime(new Date(2026, 0, 31, 0, 0, 1));
  ok(d.date === ((0 << 9) | (1 << 5) | 1) && d.time === 0, "a date before 1980 is written as 1980-01-01 00:00:00");
  ok(d2.date === ((46 << 9) | (1 << 5) | 31) && d2.time === 0, "seconds are stored in 2-second steps (00:00:01 -> 0)");
  const many = Z.writer(); const want = [];
  for (let i = 0; i < 90; i++) { const b = Buffer.from("photo " + i + " ".repeat(i)); want.push(b); many.add("progress-" + String(i).padStart(3, "0") + ".jpg", new Uint8Array(b), when); }
  const mb = bytes(many.finish()); let me = [];
  try { me = readZip(mb); } catch (e) { me = []; }
  ok(me.length === 90 && me.every((e, i) => e.data.equals(want[i])), "90 entries round-trip byte for byte");
  if (UNZIP) { const u = unzipT(mb, "many"); ok(u.ok, "unzip -t finds no errors in 90 entries (" + u.out + ")"); }
  // a sink takes each chunk as it is made (the page turns them into Blobs one photo at a time)
  const got = []; const s = Z.writer((u) => got.push(Buffer.from(u))); s.add("a.jpg", new Uint8Array(bin), when); const rest = s.finish();
  ok(rest.length === 0 && readZip(Buffer.concat(got)).length === 1, "with a sink, finish() returns nothing and the sink's chunks are the whole zip");
  let threw = false; try { s.add("late.jpg", new Uint8Array(1)); } catch (e) { threw = true; }
  ok(threw, "adding after finish() throws");
  // the parser itself is strict: one flipped data byte is caught by the CRC check
  const bad = Buffer.from(zip); bad[30 + "empty.txt".length + 30 + "progress-2026-12-01-front.jpg".length + 10] ^= 0xff;
  let caught = ""; try { readZip(bad); } catch (e) { caught = e.message; }
  ok(/CRC32/.test(caught), "(the test parser rejects a zip with one corrupted byte: " + caught + ")");
}
rmSync(tmp, { recursive: true, force: true });
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
