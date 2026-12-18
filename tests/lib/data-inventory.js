// Parser for docs/data-inventory.md: the one table that lists every piece of personal data Bodymath stores or sends.
// Shared by the privacy tests. parse(path) returns one object per row, keyed by column name.
// It throws when the header has a missing, extra or reordered column, when a row has the wrong number of cells,
// or when the file has no inventory table or more than one.
"use strict";
const fs = require("fs");

const COLUMNS = ["item", "live", "table_or_place", "health", "purpose", "legal_basis", "processor", "retention",
  "export", "delete", "privacy_keyword", "source"];

// "| a | b \| c |" -> ["a", "b | c"]. A pipe inside a cell must be escaped as \|.
function cells(line) {
  const t = line.trim();
  if (!t.startsWith("|") || !t.endsWith("|") || t.length < 2) throw new Error("not a table row: " + line);
  return t.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

function slug(item) {
  return String(item).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function parseText(text, where) {
  const lines = String(text).split(/\r?\n/);
  const at = (i) => (where || "inventory") + ":" + (i + 1);
  const starts = [];
  lines.forEach((l, i) => { if (/^\s*\|\s*item\s*\|/.test(l)) starts.push(i); });
  if (!starts.length) throw new Error((where || "inventory") + ": no table whose first column is 'item'");
  if (starts.length > 1) throw new Error(at(starts[1]) + ": a second inventory table (there must be exactly one)");
  const h = starts[0];
  const head = cells(lines[h]);
  const missing = COLUMNS.filter((c) => !head.includes(c));
  const extra = head.filter((c) => !COLUMNS.includes(c));
  if (missing.length) throw new Error(at(h) + ": missing column(s): " + missing.join(", "));
  if (extra.length) throw new Error(at(h) + ": extra column(s): " + extra.join(", "));
  if (head.join("|") !== COLUMNS.join("|")) throw new Error(at(h) + ": columns out of order; expected " + COLUMNS.join(" | "));
  const sep = lines[h + 1] === undefined ? [] : cells(lines[h + 1]);
  if (sep.length !== COLUMNS.length || !sep.every((c) => /^:?-{3,}:?$/.test(c))) throw new Error(at(h + 1) + ": expected the separator row");
  const rows = [];
  for (let i = h + 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
    const c = cells(lines[i]);
    if (c.length !== COLUMNS.length) throw new Error(at(i) + ": " + c.length + " cells, expected " + COLUMNS.length);
    const row = { line: i + 1 };
    COLUMNS.forEach((name, j) => { row[name] = c[j]; });
    row.slug = slug(row.item);
    rows.push(row);
  }
  if (!rows.length) throw new Error(at(h) + ": the table has no rows");
  return rows;
}

function parse(path) {
  return parseText(fs.readFileSync(path, "utf8"), path);
}

module.exports = { parse, parseText, slug, COLUMNS };
