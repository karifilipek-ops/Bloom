// Checks docs/data-inventory.md and its parser. Run: node tests/data-inventory.test.js   (no installs needed)
"use strict";
const path = require("path");
const { parse, parseText, slug, COLUMNS } = require("./lib/data-inventory.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
function throws(fn, re, msg) { let e = null; try { fn(); } catch (x) { e = x; } ok(!!e && re.test(e.message), msg + (e ? "" : " (did not throw)")); }

// ---------- the parser ----------
const head = "| " + COLUMNS.join(" | ") + " |", sep = "|" + COLUMNS.map(() => "---").join("|") + "|";
const row = (n) => "| " + Array.from({ length: n }, (_, i) => "c" + i).join(" | ") + " |";
ok(parseText([head, sep, row(12)].join("\n")).length === 1, "parser: a well-formed table gives one row");
ok(parseText([head, sep, "| a \\| b | " + Array(11).fill("x").join(" | ") + " |"].join("\n"))[0].item === "a | b", "parser: an escaped pipe stays in its cell");
throws(() => parseText([head.replace(" source |", ""), sep, row(11)].join("\n")), /missing column/, "parser: a missing column throws");
throws(() => parseText([head + " notes |", sep + "---|", row(13)].join("\n")), /extra column/, "parser: an extra column throws");
throws(() => parseText([head.replace("| live | table_or_place |", "| table_or_place | live |"), sep, row(12)].join("\n")), /out of order/, "parser: reordered columns throw");
throws(() => parseText([head, sep, row(11)].join("\n")), /11 cells/, "parser: a short row throws");
throws(() => parseText([head, sep, row(13)].join("\n")), /13 cells/, "parser: a long row throws");
throws(() => parseText([head, sep, row(12), "", head, sep, row(12)].join("\n")), /second inventory table/, "parser: a second table throws");
ok(slug("Progress photo files") === "progress-photo-files" && slug("Sign-in session") === "sign-in-session", "slug: lowercase, other characters become -");

// ---------- the real file ----------
let rows = [];
try { rows = parse(path.join(__dirname, "..", "docs", "data-inventory.md")); ok(true, "docs/data-inventory.md parses (" + rows.length + " rows)"); }
catch (e) { ok(false, "docs/data-inventory.md parses: " + e.message); }
const bad = (pred) => rows.filter(pred).map((r) => "line " + r.line + " (" + (r.item || "no item") + ")");
let b;
b = bad((r) => !r.item); ok(!b.length, "every row has an item" + (b.length ? ": " + b.join(", ") : ""));
b = bad((r) => !r.source); ok(!b.length, "every row has a source" + (b.length ? ": " + b.join(", ") : ""));
b = bad((r) => !/^(yes|no)$/.test(r.live)); ok(!b.length, "live is yes or no on every row" + (b.length ? ": " + b.join(", ") : ""));
b = bad((r) => !/^(yes|no)$/.test(r.health)); ok(!b.length, "health is yes or no on every row" + (b.length ? ": " + b.join(", ") : ""));
const seen = {}, dup = [];
rows.forEach((r) => { if (seen[r.slug]) dup.push(r.item); seen[r.slug] = true; });
ok(!dup.length, "item slugs are unique" + (dup.length ? ": " + dup.join(", ") : ""));
ok(rows.some((r) => r.health === "yes"), "at least one health row");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
