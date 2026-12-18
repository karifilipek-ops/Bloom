// The list-tests guard: every test file must be run by some CI job.
// Collects tests/**/*.test.js, *.test.mjs and *.browser.js (not node_modules or tests/.cache) and the test files
// referenced by tests/ci/static.sh, tests/ci/db.sh, every package.json script, and the browser shard table
// (`node tests/run-browser.js --list`). A test file referenced by none of them is an orphan. A test file that
// static.sh, db.sh or a package.json script names but that does not exist is an error too (run-browser.js
// checks its own table). Exit 0 prints "orphans: []"; otherwise exit 1 naming each file.
// Run: node tests/ci/list-tests.js
"use strict";
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const isTest = (f) => /\.(test\.js|test\.mjs|browser\.js)$/.test(f);
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".cache") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (isTest(e.name)) out.push(rel(p));
  }
  return out;
}

const problems = [];
const files = walk(path.join(ROOT, "tests"), []).sort();

// Text that registers tests with a CI job.
const sources = {};
for (const f of ["tests/ci/static.sh", "tests/ci/db.sh"]) {
  try { sources[f] = fs.readFileSync(path.join(ROOT, f), "utf8"); } catch (e) { problems.push(`missing: ${f}`); }
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
for (const [k, v] of Object.entries(pkg.scripts || {})) sources[`package.json scripts.${k}`] = v;

const list = spawnSync(process.execPath, [path.join(ROOT, "tests/run-browser.js"), "--list"], { cwd: ROOT, encoding: "utf8" });
let shards = {};
if (list.status !== 0) problems.push(`run-browser.js --list failed: ${(list.stderr || list.stdout || "").trim()}`);
try { shards = JSON.parse(list.stdout); } catch (e) { problems.push("run-browser.js --list did not print JSON"); }
const inShards = new Set(Object.values(shards).flat());

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text, f) => new RegExp("(^|[^\\w./-])" + esc(f) + "($|[^\\w./-])").test(text);

const orphans = files.filter((f) => !inShards.has(f) && !Object.values(sources).some((t) => mentions(t, f)));

// Test files named by the scripts must exist.
for (const [where, text] of Object.entries(sources)) {
  for (const m of text.matchAll(/(?:^|[^\w./-])(tests\/[\w./-]+\.(?:test\.js|test\.mjs|browser\.js))(?![\w./-])/g)) {
    if (!fs.existsSync(path.join(ROOT, m[1]))) problems.push(`missing: ${where} runs ${m[1]}, which does not exist`);
  }
}

console.log(`test files: ${files.length}; registered in shards: ${inShards.size}; script sources: ${Object.keys(sources).length}`);
orphans.forEach((f) => console.log(`FAIL orphan: ${f} is not run by any CI job (add it to package.json "test", "test:db" or a shard in tests/run-browser.js)`));
problems.forEach((p) => console.log("FAIL " + p));
console.log("orphans: " + JSON.stringify(orphans));
process.exit(orphans.length || problems.length ? 1 : 0);
