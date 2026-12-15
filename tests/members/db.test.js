// Invite-only members beta: the staging migration 008 (and its undo) on throwaway LOCAL Postgres databases.
// Never a Supabase project. Run: node tests/members/db.test.js  (skips when there's no local Postgres)
const { execFileSync } = require("child_process"); const path = require("path"); const fs = require("fs");
const root = path.join(__dirname, "..", ".."); const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { console.log("SKIP: no local Postgres"); process.exit(0); }
const MAIN = fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => read("supabase/migrations/" + f)).join("\n");
const STAGING = read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") + MAIN + read("supabase/staging/habits/005_xp.sql") + read("supabase/staging/habits/006_xp_rewards.sql") + read("supabase/staging/habits/007_photos_measurements.sql");
const UP = read("supabase/staging/members/008_member_invites.sql"), DOWN = read("supabase/staging/members/008_member_invites_down.sql");
let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const DB = "bm_members_" + process.pid;
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const policies = (db) => asPg(["psql", "-tAX", db, "-c", "select tablename || ':' || policyname || ':' || permissive || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '') from pg_policies order by 1"]).trim();
try {
  asPg(["createdb", DB]);
  psql(DB, STAGING);
  const before = policies(DB);
  psql(DB, UP + UP);                                     // runs twice safely
  report(true, "008 applies, and applies again safely");
  const out = psql(DB, read("tests/members/db.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
  out.trim().split("\n").filter((l) => l.startsWith("R|")).forEach((l) => report(l.slice(2, 3) === "t", l.slice(4)));
  psql(DB, "drop table t_results cascade; drop function t_ok(boolean, text); drop function t_err(text, text, text); drop function t_count(text); drop function as_user(uuid);");
  psql(DB, DOWN);
  report(policies(DB) === before && asPg(["psql", "-tAX", DB, "-c", "select to_regclass('public.member_invites') is null and to_regprocedure('public.is_member()') is null"]).trim() === "t", "undo (008_member_invites_down.sql): every policy exactly as before 008, list and functions gone");
  const kept = asPg(["psql", "-tAX", DB, "-c", "select count(*) from weight_log"]).trim();
  report(+kept > 0, "undo keeps everyone's data (" + kept + " weigh-ins)");
  psql(DB, UP); report(true, "008 applies again after the undo");
} catch (e) { report(false, "error: " + String(e.stderr || e.message).slice(0, 400)); }
finally { try { asPg(["dropdb", DB]); } catch (e) {} }
// production-like database: refused, nothing changed
const PDB = DB + "_prod";
try {
  asPg(["createdb", PDB]); psql(PDB, read("tests/habits/supabase-stub.sql") + MAIN);
  let refused = false; try { psql(PDB, UP); } catch (e) { refused = /PRODUCTION/.test(String(e.stderr || e.message)); }
  report(refused && asPg(["psql", "-tAX", PDB, "-c", "select to_regclass('public.member_invites') is null"]).trim() === "t", "008 refuses a production-like database and changes nothing");
} finally { try { asPg(["dropdb", PDB]); } catch (e) {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
