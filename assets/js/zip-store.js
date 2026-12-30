// A small zip writer (STORE only: files are kept as they are, no compression), for "Download all photos" on
// /progress-photos/. JPEGs are already compressed, so storing them is as small as zipping them would be.
//   var z = BMZip.writer();                  // or BMZip.writer(function sink(bytes) { ... }) to take each chunk as made
//   z.add("progress-2026-12-01-front.jpg", bytes, date);   // bytes: Uint8Array; date: a Date (local time), optional
//   var chunks = z.finish();                 // Uint8Arrays in order (empty when a sink was given): new Blob(chunks)
// Names are UTF-8 (flag bit 11). Dates are DOS local date and time (2-second steps, years 1980 to 2107).
// No zip64: up to 65,535 entries and 4 GB in total. That covers the 10,000-file limit, but not the full 5 GB storage
// limit (C36): an account holding more than about 4 GB of full photos gets the export's error line, not a zip.
// In practice a phone runs out of memory for one Blob well before that.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BMZip = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var TABLE = null;
  function crc32(u8, crc) {
    if (!TABLE) {
      TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
    }
    var x = (crc === undefined ? 0 : crc) ^ 0xffffffff;
    for (var i = 0; i < u8.length; i++) x = TABLE[(x ^ u8[i]) & 0xff] ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  }
  function utf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    var b = unescape(encodeURIComponent(s)), out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  // DOS date and time fields, local time: time = h<<11 | m<<5 | s/2, date = (year-1980)<<9 | month<<5 | day
  function dosTime(d) {
    d = d instanceof Date && !isNaN(d) ? d : new Date();
    var y = d.getFullYear();
    if (y < 1980) return { time: 0, date: (1 << 5) | 1 };                          // 1980-01-01 00:00:00
    if (y > 2107) return { time: (23 << 11) | (59 << 5) | 29, date: (127 << 9) | (12 << 5) | 31 };
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  function header(sig, size) { var b = new Uint8Array(size), v = new DataView(b.buffer); v.setUint32(0, sig, true); return { b: b, v: v }; }

  function writer(sink) {
    var chunks = [], central = [], offset = 0, count = 0, done = false;
    var put = sink || function (u8) { chunks.push(u8); };
    function emit(u8) { put(u8); offset += u8.length; }
    return {
      add: function (name, data, date) {
        if (done) throw new Error("zip already finished");
        data = data || new Uint8Array(0);
        if (count >= 0xffff || offset + data.length > 0xfffffff0) throw new Error("zip too large");
        var nm = utf8(String(name)), t = dosTime(date), crc = crc32(data), at = offset;
        var h = header(0x04034b50, 30), v = h.v;
        v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
        v.setUint16(10, t.time, true); v.setUint16(12, t.date, true);
        v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true);
        v.setUint16(26, nm.length, true); v.setUint16(28, 0, true);
        emit(h.b); emit(nm); if (data.length) emit(data);
        var c = header(0x02014b50, 46), w = c.v;
        w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true);
        w.setUint16(12, t.time, true); w.setUint16(14, t.date, true);
        w.setUint32(16, crc, true); w.setUint32(20, data.length, true); w.setUint32(24, data.length, true);
        w.setUint16(28, nm.length, true);   // extra, comment, disk, internal and external attributes stay 0
        w.setUint32(42, at, true);
        central.push(c.b, nm); count++;
      },
      finish: function () {
        if (done) throw new Error("zip already finished");
        done = true;
        var start = offset, size = 0;
        central.forEach(function (u8) { size += u8.length; emit(u8); });
        var e = header(0x06054b50, 22), v = e.v;
        v.setUint16(8, count, true); v.setUint16(10, count, true); v.setUint32(12, size, true); v.setUint32(16, start, true);
        emit(e.b);
        central = [];
        return chunks;
      }
    };
  }
  return { writer: writer, crc32: crc32, dosTime: dosTime };
});
