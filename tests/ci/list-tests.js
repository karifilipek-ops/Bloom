// The list-tests guard: every test file must be run by some CI job.
// Collects tests/**/*.test.js, *.test.mjs and *.browser.js (not node_modules or tests/.cache). A file counts as run
// by CI only when one of these starts it with `node` (tests/ci/ci-runs.js reads them; comments do not count):
//  - the package.json "test" script (static-unit runs it through tests/ci/static.sh),
//  - the "test:db" script (the db job runs it through tests/ci/db.sh),
//  - tests/ci/static.sh or tests/ci/db.sh themselves,
// or it is in a browser shard (`node tests/run-browser.js --list`) that ci.yml's browser matrix runs. Other
// package.json scripts (test:habits, test:photos, test:live, ...) do not count: no CI job runs them.
// RUN_ELSEWHERE is the one exception: the live smoke suite checks the real site, so ops-watch.yml runs it instead of
// CI; it counts only while that workflow really starts it with node.
// Also an error: a part of the CI wiring that does not run (tests/ci/ci-runs.js), and a test file that static.sh,
// db.sh or a package.json script names but that does not exist (run-browser.js checks its own table).
// Exit 0 prints "orphans: []"; otherwise exit 1 naming each file.
// Run: node tests/ci/list-tests.js
"use strict";
const fs = require("fs"), path = require("path");
const { ciRuns, nodeRuns, stripComments, isTestFile } = require("./ci-runs");

const ROOT = path.join(__dirname, "..", "..");
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".cache") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (isTestFile(e.name)) out.push(rel(p));
  }
  return out;
}

// Test files that a workflow other than ci.yml runs, and that workflow.
const RUN_ELSEWHERE = { "tests/live-smoke.browser.js": ".github/workflows/ops-watch.yml" };

const files = walk(path.join(ROOT, "tests"), []).sort();
const runs = ciRuns(ROOT);
const problems = runs.problems.slice();

// Where each test file is run (a file may be run in more than one place).
const where = {};
const add = (f, how) => (where[f] = where[f] || []).push(how);
runs.test.forEach((f) => add(f, 'npm test (static-unit)'));
runs.testDb.forEach((f) => add(f, 'npm run test:db (db)'));
runs.staticSh.forEach((f) => add(f, "tests/ci/static.sh (static-unit)"));
runs.dbSh.forEach((f) => add(f, "tests/ci/db.sh (db)"));
runs.ciShards.forEach((s) => (runs.shards[s] || []).forEach((f) => add(f, `browser (${s})`)));
for (const [f, wf] of Object.entries(RUN_ELSEWHERE)) {
  let text = "";
  try { text = stripComments(fs.readFileSync(path.join(ROOT, wf), "utf8")); } catch (e) { problems.push(`missing: ${wf}, which should run ${f}`); }
  if (nodeRuns(text).includes(f)) add(f, wf);
  else if (text) problems.push(`${wf} does not run ${f} (it is only allowed outside CI because that workflow runs it)`);
}

const orphans = files.filter((f) => !where[f]);

// Test files named by the scripts must exist.
const sources = { "tests/ci/static.sh": "", "tests/ci/db.sh": "" };
for (const f of Object.keys(sources)) { try { sources[f] = fs.readFileSync(path.join(ROOT, f), "utf8"); } catch (e) { /* reported by ciRuns */ } }
for (const [k, v] of Object.entries(runs.scripts)) sources[`package.json scripts.${k}`] = v;
for (const [src, text] of Object.entries(sources)) {
  for (const m of text.matchAll(/(?:^|[^\w./-])(tests\/[\w./-]+\.(?:test\.js|test\.mjs|browser\.js))(?![\w./-])/g)) {
    if (!fs.existsSync(path.join(ROOT, m[1]))) problems.push(`missing: ${src} runs ${m[1]}, which does not exist`);
  }
}

console.log(`test files: ${files.length}; run by CI: ${files.length - orphans.length} (npm test ${runs.test.length}, test:db ${runs.testDb.length}, static.sh ${runs.staticSh.length}, db.sh ${runs.dbSh.length}, shards ${runs.ciShards.join("/")}); outside CI: ${Object.keys(RUN_ELSEWHERE).join(", ")}`);
orphans.forEach((f) => console.log(`FAIL orphan: ${f} is not run by any CI job (start it with node in package.json "test" or "test:db", or add it to a shard in tests/run-browser.js)`));
problems.forEach((p) => console.log("FAIL " + p));
console.log("orphans: " + JSON.stringify(orphans));
process.exit(orphans.length || problems.length ? 1 : 0);
