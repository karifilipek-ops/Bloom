// Invite-only members beta: the staging migration 008 (and its undo) on throwaway LOCAL Postgres databases.
// Never a Supabase project. Run: node tests/members/db.test.js  (skips when there's no local Postgres)
// With CI, REQUIRE_PG or REQUIRE_DB set, a missing Postgres fails ("FAIL: Postgres required") instead of skipping.
const { execFileSync } = require("child_process"); const path = require("path"); const fs = require("fs");
const root = path.join(__dirname, "..", ".."); const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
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
// ===== the read-only preflight, the guards, and all-or-nothing =====
const PRE = read("supabase/staging/members/008_preflight.sql");
const pre = (db) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], "begin transaction read only;\n" + PRE + "\nrollback;").trim().split("\n").filter(Boolean).map((l) => l.split("|"));
const bad = (rows) => rows.filter((r) => r[0] === "STOP" || r[0] === "FAIL");
const fresh = (name, sql) => { const d = DB + "_" + name; asPg(["createdb", d]); if (sql) psql(d, sql); return d; };
const drop = (d) => { try { asPg(["dropdb", d]); } catch (e) {} };
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
{ const d = fresh("pre1", STAGING);
  try {
    const r = pre(d);
    report(bad(r).length === 0 && r.length >= 25, "preflight on the set-up test project (read-only transaction): " + r.length + " checks, none STOP or FAIL" + (bad(r).length ? " " + JSON.stringify(bad(r)) : ""));
    report(r.some((x) => x[0] === "OK" && /Looks like the test project/.test(x[2])) && r.some((x) => x[0] === "INFO" && /not applied yet/.test(x[2])), "preflight: identifies the test project and that 008 isn't applied yet");
    const rows = r.map((x) => x.join("|")).join("\n");
    report(!/@example\.test|[0-9a-f]{8}-[0-9a-f]{4}-/.test(rows), "preflight output contains no emails or user ids");
    psql(d, UP); const r2 = pre(d);
    report(bad(r2).length === 0 && r2.some((x) => /already applied/.test(x[2])), "preflight after 008: still clean, says it's applied");
  } finally { drop(d); } }
{ const d = fresh("pre2", read("tests/habits/supabase-stub.sql") + MAIN);
  try { const r = pre(d); report(r.some((x) => x[0] === "STOP" && /PRODUCTION/.test(x[2])), "preflight on a production-like database: STOP"); } finally { drop(d); } }
{ const d = fresh("pre3", STAGING + "alter table public.weight_log disable row level security; drop policy \"Users can delete their own saved results\" on public.saved_results; grant select on public.profiles to anon; update storage.buckets set public = true where id = 'progress-photos';");
  try {
    const r = pre(d), f = bad(r).map((x) => x[1]).join(", ");
    report(/Row-level security on weight_log/.test(f) && /Own-rows rule on saved_results \(delete\)/.test(f) && /Signed-out access to profiles/.test(f) && /Photo storage bucket/.test(f), "preflight reports each missing protection: " + f);
  } finally { drop(d); } }
{ const d = fresh("guard1", read("tests/habits/supabase-stub.sql"));   // an empty project: not set up
  try { const e = errOf(() => psql(d, UP)); report(/not the set-up test project/.test(e) && asPg(["psql", "-tAX", d, "-c", "select to_regclass('public.member_invites') is null"]).trim() === "t", "008 refuses a project that isn't set up (missing tables named), nothing changed"); } finally { drop(d); } }
{ const d = fresh("atom1", STAGING + "create function public.member_me() returns text language sql as $$ select 'x' $$;");   // makes 008 fail part-way
  try {
    const e = errOf(() => psql(d, UP));
    const left = asPg(["psql", "-tAX", d, "-c", "select (to_regclass('public.member_invites') is null) and (to_regprocedure('public.is_member()') is null) and not exists (select 1 from pg_policies where policyname = 'members only')"]).trim();
    report(/return type/.test(e) && left === "t", "008 failing part-way changes nothing (no table, function or rule left behind)");
  } finally { drop(d); } }
{ const d = fresh("rb1", read("tests/habits/supabase-stub.sql") + MAIN);
  try { const e = errOf(() => psql(d, DOWN)); report(/PRODUCTION/.test(e), "rollback refuses a production-like database"); } finally { drop(d); } }
{ const d = fresh("rb2", STAGING);
  try { const out = asPg(["psql", "-X", "-v", "ON_ERROR_STOP=1", d], DOWN); report(true, "rollback where 008 isn't applied: runs, says there is nothing to undo"); } catch (e) { report(false, "rollback where 008 isn't applied: " + String(e.stderr || e.message).slice(0, 200)); } finally { drop(d); } }
{ const d = fresh("rb3", STAGING + UP + "create view public.keep_me as select email from public.member_invites;");   // makes the rollback fail part-way
  try {
    const e = errOf(() => psql(d, DOWN));
    const still = asPg(["psql", "-tAX", d, "-c", "select (to_regclass('public.member_invites') is not null) and (select count(*) from pg_policies where policyname = 'members only') >= 3 and to_regprocedure('public.is_member()') is not null"]).trim();
    report(/depend/.test(e) && still === "t", "rollback failing part-way changes nothing (the invite rule is still fully in place)");
  } finally { drop(d); } }

// production-like database: refused, nothing changed
const PDB = DB + "_prod";
try {
  asPg(["createdb", PDB]); psql(PDB, read("tests/habits/supabase-stub.sql") + MAIN);
  let refused = false; try { psql(PDB, UP); } catch (e) { refused = /PRODUCTION/.test(String(e.stderr || e.message)); }
  report(refused && asPg(["psql", "-tAX", PDB, "-c", "select to_regclass('public.member_invites') is null"]).trim() === "t", "008 refuses a production-like database and changes nothing");
} finally { try { asPg(["dropdb", PDB]); } catch (e) {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
