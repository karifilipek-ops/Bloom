// The database suites never pass by skipping when Postgres is required (W13, C20). Each one is run against a closed
// port: with CI=1, or only REQUIRE_PG=1, it must exit 1 and print "FAIL: Postgres required"; with neither it prints
// SKIP and exits 0 (cloud sessions without Postgres). No database is touched. Run: node tests/skip-guard.test.js
"use strict";
const { spawnSync } = require("child_process"), path = require("path");
const ROOT = path.join(__dirname, "..");
const SUITES = ["tests/weight/db.test.js", "tests/members/db.test.js", "tests/members/prod.test.js", "tests/habits/db.test.js", "tests/habits/api.test.mjs",
  "tests/photos-members.test.js", "tests/photos-ops.test.js"];
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const closed = { PGHOST: "127.0.0.1", PGPORT: "1" };
function run(f, extra) {
  const env = Object.assign({}, process.env, closed, extra);
  ["CI", "REQUIRE_PG", "REQUIRE_DB"].forEach((k) => { if (!(k in extra)) delete env[k]; });
  const r = spawnSync(process.execPath, [f], { cwd: ROOT, env, encoding: "utf8", timeout: 60000 });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
for (const f of SUITES) {
  for (const [label, extra] of [["CI=1", { CI: "1" }], ["REQUIRE_PG=1", { REQUIRE_PG: "1" }]]) {
    const r = run(f, extra);
    ok(r.code === 1 && /^FAIL: Postgres required$/m.test(r.out) && !/^SKIP/m.test(r.out), f + " with " + label + " and Postgres unreachable: exits 1 with 'FAIL: Postgres required' (exit " + r.code + ")");
  }
  const r = run(f, {});
  ok(r.code === 0 && /^SKIP: no local Postgres/m.test(r.out), f + " with neither set: prints SKIP and exits 0 (exit " + r.code + ")");
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
