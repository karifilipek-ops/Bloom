// Self-test for the CI guards: each guard must go red when the thing it guards is broken, and stay green when it is
// not. Every case copies what the guard reads into a scratch folder, breaks one thing there, and runs the guard on
// the copy (the repo itself is never touched).
//  - tests/ci/list-tests.js: a test file counts only when CI really starts it (npm test, test:db, static.sh, db.sh or a
//    shard that ci.yml's matrix runs); another script, a comment or an echo does not count.
//  - tests/ci/one-ci.test.js: only a pull_request run into main reports 'main-checks'; ci.yml runs on the 'labeled'
//    pull_request type; every test:db harness keeps its Postgres-required guard; no browser suite hard-codes a port.
// Run: node tests/ci/guards.test.js
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
let pass = 0, fail = 0;
const ok = (c, m, out) => {
  if (c) { pass++; console.log("  ok   " + m); return; }
  fail++;
  console.log("  FAIL " + m + (out ? "\n" + String(out).trim().split("\n").slice(-15).map((l) => "       | " + l).join("\n") : ""));
};
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm-ci-guards-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
let seq = 0;
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const run = (dir, cmd, args) => { const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", env: ENV }); return { code: r.status, out: (r.stdout || "") + (r.stderr || "") }; };
const write = (dir, f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
// Changes one file of a copy; a change that does not apply is an error (the case would test nothing).
const edit = (dir, f, fn) => {
  const p = path.join(dir, f), before = fs.readFileSync(p, "utf8"), after = fn(before);
  if (after === before) throw new Error(`the change to ${f} did not apply`);
  fs.writeFileSync(p, after);
};
const sub = (re, to) => (t) => t.replace(re, to);
const scripts = (fn) => (t) => { const p = JSON.parse(t); fn(p.scripts); return JSON.stringify(p, null, 2) + "\n"; };
// One case: make a copy, break it, run the guard, check the result. An error while breaking it fails the case.
function check(name, make, guard, expect) {
  let r;
  try { const dir = make(); r = guard(dir); } catch (e) { ok(false, name + " (" + e.message + ")"); return; }
  ok(expect(r), name, r.out);
}

// --- copies for list-tests.js and one-ci.test.js: package.json, .github/ and tests/ (not tests/.cache) ---
function repoCopy(...changes) {
  const dir = path.join(TMP, "repo-" + ++seq);
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(ROOT, "package.json"), path.join(dir, "package.json"));
  fs.cpSync(path.join(ROOT, ".github"), path.join(dir, ".github"), { recursive: true });
  fs.cpSync(path.join(ROOT, "tests"), path.join(dir, "tests"), { recursive: true, filter: (p) => !/(^|[\\/])(node_modules|\.cache)([\\/]|$)/.test(path.relative(ROOT, p)) });
  changes.forEach(([f, fn]) => (typeof fn === "string" ? write(dir, f, fn) : edit(dir, f, fn)));
  return dir;
}
const listTests = (dir) => run(dir, process.execPath, ["tests/ci/list-tests.js"]);
const oneCi = (dir) => run(dir, process.execPath, ["tests/ci/one-ci.test.js"]);
const red = (r, ...lines) => r.code === 1 && lines.every((l) => r.out.includes(l));
const orphans = (...fs_) => (r) => r.code === 1 && r.out.includes("orphans: " + JSON.stringify(fs_.sort()));

const ZZ = ["tests/zz.test.js", 'console.log("never run"); process.exit(1);\n'];

console.log("- list-tests.js: a test file counts only when CI really starts it");
check("the unchanged copy is green (orphans: [])", () => repoCopy(), listTests, (r) => r.code === 0 && r.out.includes("orphans: []"));
check("a test file run only by a script that no CI job runs (test:zz) is an orphan",
  () => repoCopy(ZZ, ["package.json", scripts((s) => { s["test:zz"] = "node tests/zz.test.js"; })]), listTests, orphans("tests/zz.test.js"));
check("a test file added only to test:habits (no CI job runs it) is an orphan",
  () => repoCopy(ZZ, ["package.json", scripts((s) => { s["test:habits"] += " && node tests/zz.test.js"; })]), listTests, orphans("tests/zz.test.js"));
check("a test file named only in a static.sh comment line is an orphan",
  () => repoCopy(ZZ, ["tests/ci/static.sh", (t) => t + "# step zz 'node tests/zz.test.js'\n"]), listTests, orphans("tests/zz.test.js"));
check("a test file named only in a trailing db.sh comment is an orphan",
  () => repoCopy(ZZ, ["tests/ci/db.sh", (t) => t + "true  # node tests/zz.test.js\n"]), listTests, orphans("tests/zz.test.js"));
check('a test file that the "test" script only echoes is an orphan',
  () => repoCopy(ZZ, ["package.json", scripts((s) => { s.test += " && echo tests/zz.test.js"; })]), listTests, orphans("tests/zz.test.js"));
check('a test file that the "test" script starts with node is run (green)',
  () => repoCopy(["tests/zz.test.js", "process.exit(0);\n"], ["package.json", scripts((s) => { s.test += " && node tests/run-suite.mjs zz node tests/zz.test.js"; })]),
  listTests, (r) => r.code === 0 && r.out.includes("orphans: []"));
check("a test file that static.sh starts itself is run (green)",
  () => repoCopy(["tests/zz.test.js", "process.exit(0);\n"], ["tests/ci/static.sh", sub(/^(step one-ci .*)$/m, "$1\nstep zz 'node tests/zz.test.js'")]),
  listTests, (r) => r.code === 0 && r.out.includes("orphans: []"));
const launch = (JSON.parse(run(ROOT, process.execPath, ["tests/run-browser.js", "--list"]).out || "{}").launch || []);
check("a shard that ci.yml's browser matrix does not run leaves its suites orphaned",
  () => repoCopy([".github/workflows/ci.yml", sub(/^(\s*shard:\s*\[[^\]]*?),\s*launch\s*\]/m, "$1]")]), listTests,
  (r) => launch.length > 0 && red(r, "shard 'launch' is not in ci.yml's browser matrix", ...launch.map((f) => "FAIL orphan: " + f)));
check('if static.sh stops running npm test, the "test" script runs in no CI job',
  () => repoCopy(["tests/ci/static.sh", sub(/\bnpm test\b/g, "true")]), listTests,
  (r) => red(r, "tests/ci/static.sh does not run `npm test`", "FAIL orphan: tests/trend.test.js"));
check('if db.sh stops running npm run test:db, the "test:db" script runs in no CI job',
  () => repoCopy(["tests/ci/db.sh", sub(/\bnpm run test:db\b/g, "true")]), listTests,
  (r) => red(r, "tests/ci/db.sh does not run `npm run test:db`", "FAIL orphan: tests/weight/db.test.js"));
check("the live smoke suite counts only while ops-watch.yml starts it with node",
  () => repoCopy([".github/workflows/ops-watch.yml", sub(/run: node tests\/live-smoke\.browser\.js/, "run: echo tests/live-smoke.browser.js")]), listTests,
  orphans("tests/live-smoke.browser.js"));

console.log("- one-ci.test.js: the required gate, the labeled trigger, the Postgres guards and ports");
const GATE_NAME = /^( +)name: \$\{\{ github\.event_name == 'pull_request' && github\.base_ref == 'main'.*$/m;
check("the unchanged copy is green", () => repoCopy(), oneCi, (r) => r.code === 0 && / 0 failed/.test(r.out));
check("a gate named plain 'main-checks' fails (a push run would report the required check)",
  () => repoCopy([".github/workflows/ci.yml", sub(GATE_NAME, "$1name: main-checks")]), oneCi,
  (r) => red(r, "FAIL a push run reports the gate under another name", "FAIL a workflow_dispatch run reports the gate under another name"));
check("a gate that renames only push runs fails (a manual run would still report 'main-checks')",
  () => repoCopy([".github/workflows/ci.yml", sub(GATE_NAME, "$1name: main-checks${{ github.event_name == 'push' && ' (push)' || '' }}")]), oneCi,
  (r) => red(r, "FAIL a workflow_dispatch run reports the gate under another name") && !r.out.includes("FAIL a push run"));
check("a gate that pull requests into other branches also report as 'main-checks' fails",
  () => repoCopy([".github/workflows/ci.yml", sub(GATE_NAME, "$1name: ${{ github.event_name == 'pull_request' && 'main-checks' || format('main-checks ({0})', github.event_name) }}")]), oneCi,
  (r) => red(r, "FAIL a pull_request run into claude/members reports the gate under another name"));
check("a gate that no longer needs behind-main fails",
  () => repoCopy([".github/workflows/ci.yml", sub(/needs: \[static-unit, db, browser, behind-main\]/, "needs: [static-unit, db, browser]")]), oneCi,
  (r) => red(r, "FAIL the gate needs every other ci.yml job"));
check("a gate that does not always run fails",
  () => repoCopy([".github/workflows/ci.yml", sub(/^ +if: always\(\)\n( +needs:)/m, "$1")]), oneCi, (r) => red(r, "FAIL the gate runs always"));
check("a gate that ignores cancelled jobs fails",
  () => repoCopy([".github/workflows/ci.yml", sub(/ && !contains\(needs\.\*\.result, 'cancelled'\)/, "")]), oneCi, (r) => red(r, "FAIL the gate fails when a needed job failed or was cancelled"));
check("a behind-main that skips pull requests into main fails",
  () => repoCopy([".github/workflows/ci.yml", sub(/github\.base_ref == 'main' \|\| contains\(github\.event\.pull_request\.labels\.\*\.name, 'launch'\)/, "contains(github.event.pull_request.labels.*.name, 'launch')")]), oneCi,
  (r) => red(r, "FAIL behind-main runs on every pull_request into main"));
check("another workflow job called main-checks fails",
  () => repoCopy([".github/workflows/supplement-check.yml", (t) => t + "\n  main-checks:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n"]), oneCi,
  (r) => red(r, "FAIL .github/workflows/supplement-check.yml: no other job is called main-checks"));
check("pull_request types without labeled fail (adding the 'launch' label would start no run)",
  () => repoCopy([".github/workflows/ci.yml", sub(/types: \[opened, synchronize, reopened, labeled\]/, "types: [opened, synchronize, reopened]")]), oneCi,
  (r) => red(r, "FAIL ci.yml's pull_request trigger includes type 'labeled'"));
check("a bare pull_request trigger (the default types) fails",
  () => repoCopy([".github/workflows/ci.yml", sub(/^(  pull_request:)\n(?:    #.*\n)?    types: \[[^\]]*\]\n/m, "$1\n")]), oneCi,
  (r) => red(r, "FAIL ci.yml's pull_request trigger includes type 'labeled'"));
const V = "process\\.env\\.(?:CI|REQUIRE_PG|REQUIRE_DB)";   // the guard reads CI, REQUIRE_PG and REQUIRE_DB
const GUARD = new RegExp(`if \\(${V} \\|\\| ${V} \\|\\| ${V}\\) \\{[^}]*\\} `);
check("removing the Postgres-required guard from tests/weight/db.test.js fails",
  () => repoCopy(["tests/weight/db.test.js", sub(GUARD, "")]), oneCi,
  (r) => red(r, "FAIL tests/weight/db.test.js (run by test:db) keeps the Postgres-required guard") && /FAIL tests\/weight\/db\.test\.js:\d+ prints SKIP only after the Postgres-required guard/.test(r.out));
const skipLine = 'try { require("node:fs"); } catch (e) { console.log("' + 'SKIP: no fs"); process.exit(0); }\n';   // split so this file prints no SKIP itself
check("a new SKIP exit without the guard in front of it fails (even in a harness that has the guard elsewhere)",
  () => repoCopy(["tests/habits/api.test.mjs", (t) => t + skipLine]), oneCi,
  (r) => r.code === 1 && /FAIL tests\/habits\/api\.test\.mjs:\d+ prints SKIP only after the Postgres-required guard/.test(r.out) && !r.out.includes("FAIL tests/habits/api.test.mjs (run by test:db)"));
check("a suite whose BASE has no fallback to process.env.BASE fails",
  () => repoCopy(["tests/muscle-map.browser.js", sub("const BASE = process.env.BASE || 'http://localhost:8765';", "const BASE = 'http://localhost:8765';")]), oneCi,
  (r) => red(r, "FAIL tests/muscle-map.browser.js reads BASE", "FAIL tests/muscle-map.browser.js hard-codes no port"));
check("a suite that opens a literal localhost:8765 URL fails",
  () => repoCopy(["tests/accounts-switch.browser.js", sub('page.goto(BASE + "/privacy/"', 'page.goto("http://localhost:8765/privacy/"')]), oneCi,
  (r) => red(r, "FAIL tests/accounts-switch.browser.js hard-codes no port"));
check("a hard-coded port in a module the suites load (members-harness.js) fails",
  () => repoCopy(["tests/members-harness.js", (t) => t + '\nconst LEGACY = "http://127.0.0.1:8766/";\n']), oneCi,
  (r) => red(r, "FAIL tests/members-harness.js hard-codes no port"));
check("a suite that starts its own static server fails",
  () => repoCopy(["tests/staging-site.browser.js", (t) => t + '\nrequire("child_process").spawn("python3", ["-m", "http.server", "8799"]);\n']), oneCi,
  (r) => red(r, "FAIL tests/staging-site.browser.js hard-codes no port and starts no server"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
