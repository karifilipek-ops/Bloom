// What CI runs, read from the files that define it. Shared by tests/ci/list-tests.js and tests/ci/one-ci.test.js.
//  - ci.yml's static-unit job runs tests/ci/static.sh, which runs `npm test` (package.json "test");
//  - its db job runs tests/ci/db.sh, which runs `npm run test:db` (package.json "test:db");
//  - its browser job runs tests/ci/browser.sh for each shard in its matrix (the suites are in tests/run-browser.js).
// Only commands count: comments are stripped first, and a file counts as run only where a command starts it with
// `node` (`node [flags] tests/...`). A file that a script merely names (echo, a comment, a path in a string) is not run.
"use strict";
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");

// Shell and YAML comments: whole comment lines, and a '#' that starts a word to the end of the line. ('#' inside a
// word, as in ${#ARR[@]} or a URL fragment, is kept.) Erring on the side of stripping can only hide a command, which
// makes the guards fail, never pass.
const stripComments = (text) => text.split("\n").filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/(^|\s)#.*$/, "$1")).join("\n");

// The tests/ files that a command line starts with node: `node [--flag ...] tests/...` (also inside quotes).
function nodeRuns(text) {
  const out = [];
  for (const m of text.matchAll(/(?:^|[\s;&|(`'"])node((?:\s+--?[\w-]+(?:=\S+)?)*)\s+(?:\.\/)?(tests\/[\w./-]+)/g)) {
    // `node --check` (or -c) only parses the file; it does not run it
    if (/(^|\s)(--check|-c)(?=\s|=|$)/.test(m[1])) continue;
    // an echoed command (echo or printf earlier in the same command, quoted or not) is text, not a run
    const cmd = text.slice(0, m.index + 1).split(/&&|\|\||[;|\n]/).pop();
    if (/(^|[\s(`])(echo|printf)\s/.test(cmd)) continue;
    out.push(m[2]);
  }
  return out;
}

const isTestFile = (f) => /\.(test\.js|test\.mjs|browser\.js)$/.test(f);

// Everything CI runs, with any problem that means part of it does not run.
//   { problems, test, testDb, staticSh, dbSh, shards, ciShards, scripts }
// test / testDb: test files the "test" and "test:db" scripts start (empty unless static.sh runs `npm test` and db.sh
// runs `npm run test:db`); staticSh / dbSh: test files those scripts start themselves; shards: run-browser.js's
// table; ciShards: the shards ci.yml's browser matrix runs.
function ciRuns(ROOT) {
  const problems = [];
  const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch (e) { problems.push(`missing: ${f}`); return ""; } };
  let scripts = {};
  try { scripts = JSON.parse(read("package.json")).scripts || {}; } catch (e) { problems.push("package.json does not parse"); }
  const staticSh = stripComments(read("tests/ci/static.sh")), dbSh = stripComments(read("tests/ci/db.sh"));
  const ci = stripComments(read(".github/workflows/ci.yml"));

  const runsNpmTest = /\bnpm\s+(?:run\s+)?test(?![\w:-])/.test(staticSh), runsTestDb = /\bnpm\s+run\s+test:db(?![\w:-])/.test(dbSh);
  if (!runsNpmTest) problems.push('tests/ci/static.sh does not run `npm test`, so the "test" script runs in no CI job');
  if (!runsTestDb) problems.push('tests/ci/db.sh does not run `npm run test:db`, so the "test:db" script runs in no CI job');
  if (typeof scripts.test !== "string") problems.push('package.json has no "test" script');
  if (typeof scripts["test:db"] !== "string") problems.push('package.json has no "test:db" script');
  for (const [cmd, re] of [["bash tests/ci/static.sh", /\bbash\s+tests\/ci\/static\.sh(?![\w.-])/], ["bash tests/ci/db.sh", /\bbash\s+tests\/ci\/db\.sh(?![\w.-])/],
    ["bash tests/ci/browser.sh ${{ matrix.shard }}", /\bbash\s+tests\/ci\/browser\.sh\s+\$\{\{\s*matrix\.shard\s*\}\}/]]) {
    if (!re.test(ci)) problems.push(`.github/workflows/ci.yml does not run \`${cmd}\``);
  }

  const list = spawnSync(process.execPath, [path.join(ROOT, "tests/run-browser.js"), "--list"], { cwd: ROOT, encoding: "utf8" });
  let shards = {};
  if (list.status !== 0) problems.push(`run-browser.js --list failed: ${(list.stderr || list.stdout || "").trim()}`);
  try { shards = JSON.parse(list.stdout); } catch (e) { problems.push("run-browser.js --list did not print JSON"); }
  const m = ci.match(/^\s*shard:\s*\[([^\]]*)\]/m);
  const matrix = m ? m[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : [];
  if (!m) problems.push(".github/workflows/ci.yml: cannot read the browser job's shard matrix (shard: [ ... ])");
  for (const s of Object.keys(shards)) if (!matrix.includes(s)) problems.push(`shard '${s}' is not in ci.yml's browser matrix, so its suites run in no CI job`);
  for (const s of matrix) if (!shards[s]) problems.push(`ci.yml's browser matrix runs shard '${s}', which tests/run-browser.js does not have`);
  const ciShards = Object.keys(shards).filter((s) => matrix.includes(s));

  const tests = (text) => nodeRuns(text).filter(isTestFile);
  return {
    problems, scripts, shards, ciShards,
    test: runsNpmTest ? tests(stripComments(scripts.test || "")) : [],
    testDb: runsTestDb ? tests(stripComments(scripts["test:db"] || "")) : [],
    staticSh: tests(staticSh), dbSh: tests(dbSh),
  };
}

module.exports = { stripComments, nodeRuns, isTestFile, ciRuns };
