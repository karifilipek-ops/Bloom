// One CI: .github/workflows/ci.yml is the only workflow that runs the test suites, and the test dependencies are
// pinned in one place (the root package.json).
//  - .github/workflows/ holds only ci.yml, supplement-check.yml, members-nightly.yml and ops-watch.yml;
//  - no workflow other than ci.yml and members-nightly.yml runs npm test, a tests/ci script or a `node tests/...`
//    command, except ops-watch.yml running exactly `node tests/live-smoke.browser.js`;
//  - tests/package.json, tests/package-lock.json and scripts/run-browser-tests.sh do not exist;
//  - package.json devDependencies pin playwright, axe-core, path-to-regexp and posthog-js to exact versions;
//  - every line under tests/ that reads the REQUIRE_DB variable also accepts REQUIRE_PG.
// Run: node tests/ci/one-ci.test.js
"use strict";
const fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const SELF = path.relative(ROOT, __filename).split(path.sep).join("/");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
const exists = (f) => fs.existsSync(path.join(ROOT, f));

console.log("- workflows");
const WF = ".github/workflows";
const ALLOWED = ["ci.yml", "supplement-check.yml", "members-nightly.yml", "ops-watch.yml"];
const wfFiles = exists(WF) ? fs.readdirSync(path.join(ROOT, WF)).sort() : [];
ok(wfFiles.includes("ci.yml"), `${WF}/ci.yml exists`);
wfFiles.forEach((f) => ok(ALLOWED.includes(f), `${WF}/${f} is an allowed workflow (${ALLOWED.join(", ")})`));

const RUNS_TESTS = [/\bnpm\s+(?:run\s+)?test\b/, /\bnpm\s+run\s+test:/, /\bnode\s+(?:\.\/)?tests\//, /\btests\/ci\//, /\bnpx\s+playwright\s+test\b/];
const LIVE_SMOKE = "node tests/live-smoke.browser.js";
wfFiles.filter((f) => f !== "ci.yml" && f !== "members-nightly.yml").forEach((f) => {
  let text = fs.readFileSync(path.join(ROOT, WF, f), "utf8");
  if (f === "ops-watch.yml") text = text.split(LIVE_SMOKE).join("");
  const hit = RUNS_TESTS.find((re) => re.test(text));
  ok(!hit, `${WF}/${f} runs no test suite` + (f === "ops-watch.yml" ? ` (other than ${LIVE_SMOKE})` : "") + (hit ? ` (matched ${hit})` : ""));
});

console.log("- one place for test dependencies");
["tests/package.json", "tests/package-lock.json", "scripts/run-browser-tests.sh"].forEach((f) => ok(!exists(f), `${f} does not exist`));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
["playwright", "axe-core", "path-to-regexp", "posthog-js"].forEach((d) => {
  const v = (pkg.devDependencies || {})[d];
  ok(typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v), `package.json devDependencies pins ${d} to an exact version (${v})`);
});

console.log("- Postgres-required switch");
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".cache") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}
let lines = 0;
walk(path.join(ROOT, "tests"), []).filter((f) => f !== SELF && /\.(js|mjs|cjs|sh|sql)$/.test(f)).forEach((f) => {
  fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => {
    if (!/REQUIRE_DB/.test(l)) return;
    lines++;
    ok(/REQUIRE_PG/.test(l), `${f}:${i + 1} accepts REQUIRE_PG wherever it reads REQUIRE_DB`);
  });
});
ok(lines > 0, `the DB harnesses accept REQUIRE_DB as well as REQUIRE_PG (${lines} lines)`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
