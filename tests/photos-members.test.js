// Progress photos and measurements are members only on staging (F4): tests/photos-members.test.sql on a throwaway
// LOCAL Postgres database built as the staging shape (tests/lib/schema-shapes.js), never a Supabase project.
// Run: node tests/photos-members.test.js (skips without a local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a
// missing Postgres fails with "FAIL: Postgres required"). The database name ends with this process's pid.
"use strict";
const { execFileSync } = require("child_process");
const shapes = require("./lib/schema-shapes.js");
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const DB = "bm_photos_members_" + process.pid;
try {
  asPg(["createdb", DB]);
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", DB], shapes.staging());
  const out = asPg(["psql", "-q", "-X", "-tA", "-v", "ON_ERROR_STOP=1", DB], shapes.read("tests/photos-members.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
  const rows = out.trim().split("\n").filter((l) => l.startsWith("R|"));
  rows.forEach((l) => report(l.slice(2, 3) === "t", l.slice(4)));
  report(rows.length >= 40, "every check ran (" + rows.length + ")");
} catch (e) { report(false, "error: " + String(e.stderr || e.message).slice(0, 600)); }
finally { try { asPg(["dropdb", DB]); } catch (e) {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail || !pass ? 1 : 0);
