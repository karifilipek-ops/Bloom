// Reading weigh-ins out of a CSV file, a pasted list, an Apple Health export.xml or the Apple Health shortcut's
// #hk= lines. Pure: no page, storage or clock code ("today" is always passed in). The rules come from
// weight-validate.js (BMWeightValidate), the same ones the log sheet uses, so no import path can send a date or a
// weight the sheet would refuse.
// Browser: window.BMWeightImport (load weight-validate.js first). Node (tests): module.exports.
//   - acceptDate(iso, todayIso)    a real calendar date, not before 2000-01-01 and not after todayIso
//   - hasYear(raw)                 the text names a 4-digit year (19xx or 20xx); only then may Date.parse read it
//   - splitRecords(text, delim)    RFC 4180: double quotes group cells (delimiters and line breaks inside stay), ""
//                                  is a quote; delim omitted: tab, then ";", then "," (whichever the first line has
//                                  outside quotes)
//   - parseCsv(text, fallbackUnit) -> null | { rows: [{ d: { y, a, b, iso }, w }], skipped, ambiguous, order,
//                                  unit, unitSure }. skipped: lines with no readable date or weight. order: "md" or
//                                  "dm", picked from the dates when only one reading fits; ambiguous: both fit.
//   - importEntries(imp, todayIso) -> { list: [{ date, weight, unit }], skipped, badDate, badWeight }: the rows that
//                                  pass both rules (one per date, the last line wins); skipped = every line left out
//   - hkParse(raw)                 shortcut lines "2026-12-08T07:10:00-08:00|182.4|lb" (also kg, st) ->
//                                  { days: { "2026-12-08": { t, w, u } }, skipped } keeping each day's first weigh-in
//   - hkRows(raw, todayIso)        -> { list: [{ date, weight, unit }], skipped }: hkParse, then both rules
//   - healthScanner()              Apple Health export.xml, fed in slices: push(text) per slice, end(text) once ->
//                                  an imp object like parseCsv's (health: true), each day's first weigh-in
//   - csvCell(s)                   one cell for the CSV export: a cell that starts with = + - @ tab or CR gets a
//                                  leading apostrophe, so spreadsheets show it as text; a cell with " , CR or LF is
//                                  quoted ("" inside)
(function (root) {
  "use strict";
  var V = typeof module === "object" && module.exports ? require("./weight-validate.js") : root.BMWeightValidate;
  var LB = V.KG_PER_LB;

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function acceptDate(iso, todayIso) { return V.validDate(todayIso) && V.okDate(iso, todayIso); }
  function hasYear(raw) { return /(^|[^\d])(19|20)\d{2}([^\d]|$)/.test(String(raw || "")); }
  // a date written with a month name ("Mar 4, 2026", "4 March 2026 at 7:10 AM"), read by Date.parse in local time, as
  // YYYY-MM-DD and HH:MM. null unless the text itself names the year, the month and the day Date.parse settled on:
  // "12/31", "March 4", "4 Mar" (no year: V8 reads them as 2001), "2026", "March 2026", "2026-03" (no day: V8 invents
  // the 1st, or in UTC the day before) and "Feb 30, 2026" (V8 rolls it on to Mar 2) are never imported as some other day.
  var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var MONTH_RE = /(?:^|[^a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?=$|[^a-z])/i;
  function looseDate(raw) {
    raw = String(raw == null ? "" : raw);
    var mm = MONTH_RE.exec(raw);
    if (!hasYear(raw) || !mm) return null;
    var t = Date.parse(raw.replace(/\s+at\s+/i, " "));
    if (!isFinite(t)) return null;
    var d = new Date(t), nums = raw.replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ").match(/\d+/g) || [];   // times aside
    if (MONTHS.indexOf(mm[1].toLowerCase()) !== d.getMonth() || nums.indexOf(String(d.getFullYear())) < 0 ||
        !nums.some(function (n) { return n.length <= 2 && +n === d.getDate(); })) return null;
    return { y: d.getFullYear(), a: d.getMonth() + 1, b: d.getDate(), iso: true, tm: pad(d.getHours()) + ":" + pad(d.getMinutes()) };
  }
  // a weight cell: "182.4", "80,5", "182.4 lb" -> number; NaN for a negative or anything without one number
  function weightOf(cell) {
    var s = String(cell == null ? "" : cell).trim().replace(/\s*(kg|kgs|kilos?|kilograms?|lb|lbs|pounds?|st|stone)\.?$/i, "");
    return V.parseWeight(s);
  }

  // ---------- CSV (RFC 4180) ----------
  function outsideQuotes(line) { return String(line).replace(/"[^"]*("|$)/g, ""); }
  function pickDelim(text) {
    var first = outsideQuotes(String(text).split(/\r?\n/).filter(function (l) { return l.trim(); })[0] || "");
    return ["\t", ";", ","].filter(function (d) { return first.indexOf(d) >= 0; })[0] || ",";
  }
  function splitRecords(text, delim) {
    text = String(text == null ? "" : text);
    if (delim == null) delim = pickDelim(text);
    var out = [], row = [], cell = "", q = false, i = 0, n = text.length, quoted = false;
    function endCell() { row.push(quoted ? cell : cell.trim()); cell = ""; quoted = false; }
    function endRow() { endCell(); if (row.some(function (c) { return c.trim() !== ""; })) out.push(row.map(function (c) { return c.trim(); })); row = []; }
    for (; i < n; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && !cell.trim()) { q = true; quoted = true; cell = ""; }
      else if (ch === delim) endCell();
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; endRow(); }
      else cell += ch;
    }
    endRow();
    return out;
  }
  // one date cell -> { y, a, b, iso } (a, b: month and day when iso, else the two numbers in written order), or null
  function dateOf(raw) {
    var m;
    raw = String(raw || "").trim();
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?![\d])/.exec(raw))) return { y: +m[1], a: +m[2], b: +m[3], iso: true };
    if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})(?![\d])/.exec(raw))) return { y: m[3].length === 2 ? 2000 + +m[3] : +m[3], a: +m[1], b: +m[2] };
    return looseDate(raw);
  }
  function parseCsv(text, fallbackUnit) {
    var rows = splitRecords(text);
    if (!rows.length) return null;
    // a first line with no date and no number in it is a header ("Date,Weight (kg)")
    var head = rows[0].map(function (c) { return c.toLowerCase(); }), hasHeader = !rows[0].some(function (c) { return dateOf(c) || weightOf(c) > 0 || /^-?\d+([.,]\d+)?$/.test(c); });
    var dc = 0, wc = 1, unitHint = null;
    if (hasHeader) {
      head.forEach(function (c, i) { if (/date|day|time/.test(c)) dc = i; });
      var wi = head.findIndex(function (c) { return /weight|kg|lb|lbs|pounds|kilo/.test(c); });
      if (wi >= 0) wc = wi; else wc = dc === 0 ? 1 : 0;
      var hw = head[wc] || "";
      if (/\bkg|kilo/.test(hw)) unitHint = "kg"; else if (/\blb|pound/.test(hw)) unitHint = "lb";
      var uc = head.findIndex(function (c) { return /^unit/.test(c); });
      rows = rows.slice(1);
      if (uc >= 0 && rows.length) { var u0 = (rows[0][uc] || "").toLowerCase(); if (/kg/.test(u0)) unitHint = "kg"; if (/lb/.test(u0)) unitHint = "lb"; }
    }
    var parsed = [], skipped = 0, both = false, md = 0, dm = 0;
    rows.forEach(function (r) {
      var d = dateOf(r[dc]), w = weightOf(r[wc]);
      if (!d || !(w > 0)) { skipped++; return; }          // the weight rule needs the unit: importEntries
      if (!d.iso) {
        if (d.a > 12 && d.b <= 12) dm++;                   // 31/03/2026: only day-first fits
        else if (d.b > 12 && d.a <= 12) md++;              // 03/31/2026: only month-first fits
        else if (d.a <= 12 && d.b <= 12 && d.a !== d.b) both = true;
      }
      parsed.push({ d: d, w: w });
    });
    var ws = parsed.map(function (p) { return p.w; }).sort(function (a, b) { return a - b; }), med = ws[Math.floor(ws.length / 2)] || 0;
    var unitGuess = unitHint || (med > 140 ? "lb" : med && med < 90 ? "kg" : null);
    var decided = (dm > 0) !== (md > 0);                   // the dates themselves say which comes first
    return { rows: parsed, skipped: skipped, ambiguous: dm > 0 && md > 0 || !decided && both, order: dm > 0 && !md ? "dm" : "md",
             unit: unitGuess || fallbackUnit || "lb", unitSure: !!unitGuess };
  }
  function importEntries(imp, todayIso) {
    var out = { list: [], skipped: 0, badDate: 0, badWeight: 0 };
    if (!imp) return out;
    var seen = {};
    imp.rows.forEach(function (p) {
      var mf = p.d.iso || imp.order !== "dm", month = mf ? p.d.a : p.d.b, day = mf ? p.d.b : p.d.a;
      var iso = String(p.d.y).padStart(4, "0") + "-" + pad(month) + "-" + pad(day);
      if (!acceptDate(iso, todayIso)) { out.badDate++; return; }
      var w = V.round1(p.w);
      if (!V.validWeight(w, imp.unit)) { out.badWeight++; return; }
      seen[iso] = { date: iso, weight: w, unit: imp.unit };
    });
    out.list = Object.keys(seen).sort().map(function (k) { return seen[k]; });
    out.skipped = (imp.skipped || 0) + out.badDate + out.badWeight;
    return out;
  }

  // ---------- the Apple Health shortcut (#hk=) ----------
  function hkParse(raw) {
    var txt = String(raw == null ? "" : raw), days = {}, skipped = 0;
    for (var i = 0; i < 2 && /%[0-9a-f]{2}/i.test(txt); i++) { try { txt = decodeURIComponent(txt); } catch (e) { break; } }
    txt.split(/\r?\n|;/).forEach(function (line) {
      if (!line.trim()) return;
      var f = line.split("|");
      if (f.length < 2) { skipped++; return; }
      var ds = f[0].trim(), us = (f[2] || f[1]).trim().toLowerCase(), v = weightOf(f[1]);
      var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(ds), date, tm;
      if (m) { date = m[1] + "-" + m[2] + "-" + m[3]; tm = (m[4] || "99") + ":" + (m[5] || "99"); }
      else { var d = looseDate(ds); if (!d) { skipped++; return; } date = d.y + "-" + pad(d.a) + "-" + pad(d.b); tm = d.tm; }
      var u = /kg|kilo/.test(us) ? "kg" : /\bst\b|stone/.test(us) ? "st" : "lb";
      if (!(v > 0)) { skipped++; return; }
      var w = u === "st" ? v * 14 : v, wu = u === "kg" ? "kg" : "lb";   // stone is kept in pounds
      if (!days[date] || tm < days[date].t) days[date] = { t: tm, w: w, u: wu };   // a later one that day: not skipped, just not first
    });
    return { days: days, skipped: skipped };
  }
  function hkRows(raw, todayIso) {
    var p = hkParse(raw), list = [], skipped = p.skipped;
    Object.keys(p.days).sort().forEach(function (date) {
      var x = p.days[date], w = V.round1(x.w);
      if (!acceptDate(date, todayIso) || !V.validWeight(w, x.u)) { skipped++; return; }
      list.push({ date: date, weight: w, unit: x.u });
    });
    return { list: list, skipped: skipped };
  }

  // ---------- the CSV export's cells ----------
  function csvCell(s) {
    s = String(s == null ? "" : s);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // ---------- Apple Health export.xml ----------
  // Every weight is a <Record type="HKQuantityTypeIdentifierBodyMass" ... unit="lb" startDate="2024-01-02 07:10:00
  // -0800" value="182.4">. The device attribute holds "<<HKDevice ...>" (angle brackets inside quotes), so attributes
  // are read one quoted pair at a time rather than up to the first ">".
  function healthScanner() {
    var KEY = 'type="HKQuantityTypeIdentifierBodyMass"', AT = /\s+([\w:]+)="([^"]*)"/y;
    var CARRY_MAX = 65536;                               // a real record is a few hundred characters
    var carry = "", days = {}, units = { lb: 0, kg: 0 }, skipped = 0;
    function take(at) {
      var u = (at.unit || "").toLowerCase(), v = parseFloat(at.value), dm = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(at.startDate || "");
      u = u === "kg" ? "kg" : u === "lb" ? "lb" : null;
      if (!dm || !u || !V.validWeight(V.round1(v), u)) { skipped++; return; }
      units[u]++;
      var key = dm[1] + "-" + dm[2] + "-" + dm[3], rec = { t: dm[4], kg: u === "kg" ? v : v * LB };
      if (!days[key] || dm[4] < days[key].t) days[key] = rec;
    }
    // reads the weight records in text; returns the part to carry into the next slice (a record cut in half, or the
    // last few hundred characters in case the cut fell inside "<Record type=...")
    function scan(text, final) {
      var i = 0, keep = Math.max(0, text.length - 600);
      while ((i = text.indexOf(KEY, i)) >= 0) {
        var st = text.lastIndexOf("<Record", i);
        if (st < 0) { i += KEY.length; continue; }
        var p = st + 7, at = {}, m;
        for (;;) { AT.lastIndex = p; m = AT.exec(text); if (!m) break; at[m[1]] = m[2]; p = AT.lastIndex; }
        if (!/^\s*\/?>/.test(text.substr(p, 4))) {
          // cut off by the end of the slice: finish it with the next one. A record that still doesn't close with plenty
          // of text after it (an unquoted attribute, say) is unreadable: count it and read on, so one bad record never
          // hides the rest of the file or makes the carried text grow without end
          if (!final && text.length - st < CARRY_MAX) return text.slice(st);
          skipped++; i = Math.max(p, i + KEY.length); keep = Math.max(keep, i); continue;
        }
        take(at);
        i = p; keep = Math.max(keep, p);
      }
      return final ? "" : text.slice(keep);
    }
    return {
      push: function (text) { carry = scan(carry + text, false); },
      end: function (text) {
        scan(carry + (text || ""), true); carry = "";
        var u = units.kg > units.lb ? "kg" : "lb";
        var rows = Object.keys(days).sort().map(function (k) {
          var p = k.split("-"), w = u === "kg" ? days[k].kg : days[k].kg / LB;
          return { d: { y: +p[0], a: +p[1], b: +p[2], iso: true }, w: V.round1(w) };
        });
        return { rows: rows, skipped: skipped, ambiguous: false, order: "md", unit: u, unitSure: true, health: true };
      }
    };
  }

  var api = { acceptDate: acceptDate, hasYear: hasYear, splitRecords: splitRecords, parseCsv: parseCsv, importEntries: importEntries,
              hkParse: hkParse, hkRows: hkRows, healthScanner: healthScanner, csvCell: csvCell };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BMWeightImport = api;
})(this);
