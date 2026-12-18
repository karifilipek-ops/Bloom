// Profile-area grep checks (no browser, no database). Run: node tests/profile-static.test.js
//   1. assets/js/members.js defines habitsAllowed and habitsAsk exactly once each (a second copy silently shadows the
//      first, so an edit to one would do nothing) and has no inline onclick= handler (they break under a CSP).
//   2. No staging file defines delete_my_account: its only definition lives in supabase/migrations. setup-all.sql is
//      built from the migrations, so a definition there is allowed only inside a supabase/migrations part.
//   3. The health-data page path is /consumer-health-data/; the old path never appears anywhere in the repo.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const count = (s, re) => (s.match(re) || []).length;

console.log("1. members.js: one definition each, no inline handlers");
{
  const src = read("assets/js/members.js");
  const fa = count(src, /\bfunction\s+habitsAllowed\s*\(/g);
  const va = count(src, /\bvar\s+habitsAsk\b/g);
  const fk = count(src, /\bfunction\s+habitsAsk\s*\(/g);
  ok(fa === 1, "exactly one 'function habitsAllowed' (" + fa + ")");
  // habitsAsk is the cached promise habitsAllowed shares; it is declared once, as a var (a function of that name is a
  // second definition too)
  ok(va + fk === 1, "exactly one habitsAsk definition (var " + va + ", function " + fk + ")");
  const inline = src.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /onclick=/i.test(l));
  ok(!inline.length, "no 'onclick=' in assets/js/members.js" + inline.map(([n, l]) => "\n        line " + n + ": " + l.trim().slice(0, 120)).join(""));
}

console.log("2. delete_my_account is defined only in supabase/migrations");
{
  const DEF = /function\s+(public\.)?"?delete_my_account"?\s*\(/i;
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "supabase/staging"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((f) => f && /\.sql$/.test(f) && fs.existsSync(path.join(ROOT, f)));
  ok(files.length > 3, "staging SQL files found (" + files.length + ")");
  const hits = [];
  for (const f of files) {
    const lines = read(f).split("\n");
    if (f === "supabase/staging/setup-all.sql") {
      // which part each line belongs to: the builder writes "-- ====\n-- <part path>\n-- ====" before every part
      let part = "(header)";
      lines.forEach((l, i) => {
        const m = /^-- (supabase\/\S+\.sql)\s*$/.exec(l);
        if (m && /^-- =+\s*$/.test(lines[i - 1] || "") && /^-- =+\s*$/.test(lines[i + 1] || "")) part = m[1];
        if (DEF.test(l) && !/^supabase\/migrations\//.test(part)) hits.push(f + ":" + (i + 1) + " (part " + part + ")");
      });
    } else {
      lines.forEach((l, i) => { if (DEF.test(l)) hits.push(f + ":" + (i + 1)); });
    }
  }
  ok(!hits.length, "no staging file defines delete_my_account" + hits.map((h) => "\n        " + h).join(""));
  const mig = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => /\.sql$/.test(f) && /create\s+(or\s+replace\s+)?function\s+public\.delete_my_account\s*\(/i.test(read("supabase/migrations/" + f)));
  ok(mig.length >= 1, "delete_my_account is defined in supabase/migrations (" + mig.join(", ") + ")");
}

console.log("3. no link or reference to the retired health-data path");
{
  const OLD = "/privacy/" + "health-data/";            // built here so this file doesn't match itself
  let out = "";
  try { out = execFileSync("git", ["grep", "-n", "-F", "--untracked", "-e", OLD, "--", ".", ":!node_modules"], { cwd: ROOT, encoding: "utf8" }); }
  catch (e) { if (e.status !== 1) throw e; }        // git grep exits 1 when nothing matches
  const lines = out.split("\n").filter(Boolean);
  ok(!lines.length, "'" + OLD + "' appears nowhere" + lines.slice(0, 10).map((l) => "\n        " + l.slice(0, 160)).join(""));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
