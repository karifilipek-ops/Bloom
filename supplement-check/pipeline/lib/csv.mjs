// Minimal RFC 4180 CSV reader: quoted fields, doubled quotes, newlines inside quotes, CRLF or LF.
// Yields one object per row keyed by the header row. Uses a sticky regex so scanning happens in native code
// (the NIH export is ~800 MB of CSV). No dependencies.

const FIELD = /(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r\n|\n|\r|$)/y;

export function* parseCsv(text, { header = true } = {}) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  let cols = null;
  let row = [];
  while (i < n) {
    FIELD.lastIndex = i;
    const m = FIELD.exec(text);
    if (!m) throw new Error("csv: cannot parse at offset " + i);
    row.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    i = FIELD.lastIndex;
    const sep = m[3];
    if (sep === ",") {
      if (i >= n) row.push("");
      continue;
    }
    // end of row
    if (!(row.length === 1 && row[0] === "")) {
      if (!header) yield row;
      else if (!cols) cols = row.map((s) => s.replace(/^\uFEFF/, "").trim());
      else {
        const o = {};
        for (let k = 0; k < cols.length; k++) o[cols[k]] = row[k] ?? "";
        yield o;
      }
    }
    row = [];
    if (sep === "") break;
  }
}

export function csvHeader(text) {
  const r = parseCsv(text, { header: false }).next();
  return r.done ? [] : r.value.map((s) => s.trim());
}

export function toCsv(rows, cols) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
}
