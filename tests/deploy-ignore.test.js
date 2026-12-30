// Internal files never reach the website: every internal path is matched by a .vercelignore rule, and the site
// itself (pages, assets, serverless functions) is not.
// .vercelignore uses .gitignore syntax; the matcher below covers what this repo uses (comments, blank lines,
// "dir/", "/anchored", bare names, "*" and "?" globs, "!" negation; a path is ignored when it or any parent
// directory is).
//   node tests/deploy-ignore.test.js
"use strict";
const fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

function parse(text) {
  const rules = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/\s+$/, "");
    if (!line || line.startsWith("#")) continue;
    let neg = false;
    if (line.startsWith("!")) { neg = true; line = line.slice(1); }
    const dirOnly = line.endsWith("/");
    if (dirOnly) line = line.replace(/\/+$/, "");
    const anchored = line.includes("/");               // a slash anywhere but the end anchors the rule at the root
    line = line.replace(/^\/+/, "");
    const src = line.split("").map((ch) => (ch === "*" ? "[^/]*" : ch === "?" ? "[^/]" : ch.replace(/[.+^${}()|[\]\\]/g, "\\$&"))).join("");
    rules.push({ neg, dirOnly, anchored, re: new RegExp("^" + src + "$") });
  }
  return rules;
}
// matchOne: does the rule match exactly this path (isDir says whether the path is a directory)?
function matchOne(rule, p, isDir) {
  if (rule.dirOnly && !isDir) return false;
  if (rule.anchored) return rule.re.test(p);
  return rule.re.test(p.split("/").pop());
}
// ignored: the path, or any directory above it, is ignored by the last rule that matches it
function ignored(rules, p) {
  const isDirPath = p.endsWith("/");
  const parts = p.replace(/\/+$/, "").split("/");
  for (let i = 1; i <= parts.length; i++) {
    const sub = parts.slice(0, i).join("/");
    const isDir = i < parts.length || isDirPath;
    let state = false;
    for (const r of rules) if (matchOne(r, sub, isDir)) state = !r.neg;
    if (state) return true;
  }
  return false;
}

console.log("1. the matcher");
{
  const r = parse("# c\n\ndocs/\n/top.md\nnotes.txt\n*.log\ntools/\n!tools/keep.js\nlib/*.js\n!lib/keep.js\n");
  ok(ignored(r, "docs/") && ignored(r, "docs/ops.md") && ignored(r, "docs/drafts/a.md"), "dir rule covers the dir and everything under it");
  ok(!ignored(r, "docs.md") && !ignored(r, "mydocs/x"), "dir rule does not match a file or a longer name");
  ok(ignored(r, "top.md") && !ignored(r, "a/top.md"), "/anchored matches only at the root");
  ok(ignored(r, "a/b/notes.txt") && ignored(r, "x/y.log"), "bare names and globs match at any depth");
  ok(!ignored(r, "index.html") && !ignored(r, "api/health.mjs"), "unlisted paths are deployed");
  ok(!ignored(r, "lib/keep.js") && ignored(r, "lib/other.js"), "! negation re-includes a file");
  ok(ignored(r, "tools/keep.js"), "as in .gitignore, a file under an ignored directory cannot be re-included");
}

const rules = parse(fs.readFileSync(path.join(ROOT, ".vercelignore"), "utf8"));

console.log("2. internal paths are never deployed");
const INTERNAL = [
  "docs/", "docs/ops.md", "docs/launch-runbook.md", "docs/data-inventory.md",
  "supabase/", "supabase/migrations/20261220000900_habits_ops.sql", "supabase/rollback/", "supabase/ops/ops_cron_enable.sql", "supabase/staging/setup-all.sql",
  "tools/", "tools/habits-rls-probe.mjs", "tools/build-staging-setup.mjs",
  "tests/", "tests/habits/health.test.mjs", "tests/deploy-ignore.test.js",
  ".github/", ".github/workflows/ci.yml",
  "PRODUCT.md", "DESIGN.md", "CLAUDE.md", ".impeccable/",
];
for (const p of INTERNAL) ok(ignored(rules, p), `${p} is matched by a .vercelignore rule`);

console.log("3. the site itself is deployed");
const PUBLIC = ["index.html", "assets/js/habits/app.js", "habits/", "api/_lib/env.mjs", "api/_lib/habits-health.mjs", "api/habits/env.mjs", "vercel.json"];
for (const p of PUBLIC) ok(!ignored(rules, p), `${p} is not ignored`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || !pass ? 1 : 0);
