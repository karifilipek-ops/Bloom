// Account deletion in the database: delete_my_account() (supabase/migrations/20261220001000_delete_my_account_v3.sql)
// on throwaway LOCAL Postgres databases, never a Supabase project, built as BOTH schema shapes of
// tests/lib/schema-shapes.js: the production-only build (stub + supabase/migrations) and the staging build (stub +
// tests/lib/mark-staging.sql + `node tools/build-staging-setup.mjs --list`). The checks are in tests/members/prod.test.sql.
//   node tests/members/prod.test.js   (skips without local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set it fails instead)
const { execFileSync } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const TEST = shapes.read("tests/lib/consent-helper.sql") + shapes.read("tests/members/prod.test.sql");   // t_consent(uid) first
for (const [tag, shape, want] of [["p", shapes.production() + "\ninsert into bm_private.environment values (true, 'production');", 11], ["s", shapes.staging(), 17]]) {
  const DB = "bm_members_prod_" + tag + "_" + process.pid;
  try {
    asPg(["createdb", DB]);
    const out = asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DB], "set client_min_messages = warning;\n" + shape + "\n" + TEST);
    const lines = out.split("\n").filter((l) => /^[tf]\|/.test(l));
    lines.forEach((l) => report(l[0] === "t", l.slice(2)));
    report(lines.length >= want, (tag === "p" ? "production-only" : "staging") + " build: " + lines.length + " checks ran (at least " + want + ")");
  } catch (e) { report(false, (tag === "p" ? "production-only" : "staging") + " build: error " + String(e.stderr || e.message).slice(0, 600)); }
  finally { try { asPg(["dropdb", DB]); } catch (e) {} }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || !pass ? 1 : 0);
