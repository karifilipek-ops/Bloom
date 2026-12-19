// Invite-only members beta: the staging gate (the overlay in supabase/staging/overlay/, part of setup-all.sql) and its
// undo, on throwaway LOCAL Postgres databases. Never a Supabase project. Run: node tests/members/db.test.js
// (skips when there's no local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a missing Postgres fails with
// "FAIL: Postgres required"). Schemas are built only as tests/lib/schema-shapes.js's two shapes.
const { execFileSync } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
const STAGING = shapes.staging();                                     // the staging shape: the gate is already in it
const PRODUCTION = shapes.production() + "\ninsert into bm_private.environment values (true, 'production');";
// the staging gate is the overlay part of --list; its undo and its preflight sit next to it
const GATE = shapes.stagingFiles().filter((f) => f.startsWith("supabase/staging/overlay/"));
const UP = GATE.map(read).join("\n"), DOWN = GATE.slice().reverse().map((f) => read(f.replace(/\.sql$/, "_down.sql"))).join("\n");
let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const DB = "bm_members_" + process.pid;
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const policies = (db) => asPg(["psql", "-tAX", db, "-c", "select tablename || ':' || policyname || ':' || permissive || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '') from pg_policies order by 1"]).trim();
// everything the gate creates or touches that isn't a policy: functions (with bodies) in public and bm_private, triggers
// on auth.users, the invitation list and the accounts
const objects = (db) => asPg(["psql", "-tAX", db, "-c", "select 'fn:' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proconfig, ','), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'bm_private') union all select 'trg:' || tgname || ':' || tgfoid::regproc::text from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal union all select 'inv:' || email || ':' || coalesce(revoked_at::text, '') from public.member_invites union all select 'user:' || id from auth.users order by 1"]).trim();
const firstDiff = (a, b) => { const x = a.split("\n"), y = b.split("\n"); for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return (x[i] || "(none)") + " -> " + (y[i] || "(none)"); return ""; };
// H10's guarded delete_my_account (P7/X5b's v3); until that migration lands, only the single definition is checked
const GUARDED_DMA_VERSION = "20261220001000";
const MIGRATIONS = require("path").join(shapes.root, "supabase/migrations");
const GUARDED_DMA_MIGRATION = () => require("fs").readdirSync(MIGRATIONS).find((f) => f.startsWith(GUARDED_DMA_VERSION + "_") && /\.sql$/.test(f)) || null;
const migrationsDefining = (fn) => require("fs").readdirSync(MIGRATIONS).filter((f) => /\.sql$/.test(f) && new RegExp("create\\s+(or\\s+replace\\s+)?function\\s+public\\." + fn + "\\s*\\(", "i").test(read("supabase/migrations/" + f)));
const PROD_BODY = "select (prosrc !~ 'member_invites') and prosrc ~ 'auth.users' from pg_proc where oid = to_regprocedure('public.is_member_id(uuid)')";
try {
  asPg(["createdb", DB]);
  psql(DB, STAGING);
  psql(DB, DOWN);                                        // the staging shape without its gate: the state before it
  const before = policies(DB);
  report(!/members only/.test(before) && q1(DB, PROD_BODY) === "t", "staging shape minus the gate: no members-only rule, is_member_id has its production body");
  psql(DB, UP + UP);                                     // runs twice safely
  report(true, "the staging gate applies, and applies again safely");
  const out = psql(DB, read("tests/lib/consent-helper.sql") + read("tests/members/db.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
  out.trim().split("\n").filter((l) => l.startsWith("R|")).forEach((l) => report(l.slice(2, 3) === "t", l.slice(4)));
  psql(DB, "drop table t_results cascade; drop function t_ok(boolean, text); drop function t_err(text, text, text); drop function t_count(text); drop function as_user(uuid);");
  const withGate = policies(DB), objWithGate = objects(DB);
  psql(DB, UP);
  report(policies(DB) === withGate, "applying the gate once more changes no policy");
  const objAgain = objects(DB);
  report(objAgain === objWithGate, "applying the gate once more changes no function, trigger, invitation or account" + (objAgain === objWithGate ? "" : " [" + firstDiff(objWithGate, objAgain) + "]"));
  // delete_my_account has one definition, from supabase/migrations: the gate (run last in setup-all) never re-creates it
  const dma = q1(DB, "select count(*) || '|' || coalesce(max(prosrc), '') from pg_proc where proname = 'delete_my_account'"), dmaN = +dma.split("|")[0];
  const fromMigrations = migrationsDefining("delete_my_account");
  if (GUARDED_DMA_MIGRATION()) {
    report(dmaN === 1 && /photos remain/.test(dma), "exactly one delete_my_account after the gate, and it is the guarded one ('photos remain') from " + GUARDED_DMA_MIGRATION());
  } else {
    report(dmaN === 1 && fromMigrations.length >= 1, "exactly one delete_my_account after the gate (" + dmaN + "), defined only in supabase/migrations (" + fromMigrations.join(", ") + "); the 'photos remain' body check waits for migration " + GUARDED_DMA_VERSION);
  }
  psql(DB, DOWN);
  report(policies(DB) === before && q1(DB, "select to_regclass('public.member_invites') is null and to_regprocedure('public.member_me()') is null and not exists (select 1 from pg_trigger where tgname = 'member_invites_on_user_delete')") === "t" && q1(DB, PROD_BODY) === "t",
    "undo (the gate's _down file): every policy exactly as before the gate, list, functions and trigger gone, is_member_id back to production");
  const kept = q1(DB, "select count(*) from weight_log");
  report(+kept > 0, "undo keeps everyone's data (" + kept + " weigh-ins)");
  psql(DB, UP); report(true, "the staging gate applies again after the undo");
} catch (e) { report(false, "error: " + String(e.stderr || e.message).slice(0, 400)); }
finally { try { asPg(["dropdb", DB]); } catch (e) {} }
// ===== the read-only preflight, the guards, and all-or-nothing =====
const OVERLAY = GATE[0].replace(/[^/]*$/, "");
const PRE = require("fs").readdirSync(require("path").join(shapes.root, OVERLAY)).filter((f) => /preflight\.sql$/.test(f)).map((f) => read(OVERLAY + f)).join("\n");
const pre = (db) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], "begin transaction read only;\n" + PRE + "\nrollback;").trim().split("\n").filter(Boolean).map((l) => l.split("|"));
const bad = (rows) => rows.filter((r) => r[0] === "STOP" || r[0] === "FAIL");
const fresh = (name, sql) => { const d = DB + "_" + name; asPg(["createdb", d]); if (sql) psql(d, sql); return d; };
const drop = (d) => { try { asPg(["dropdb", d]); } catch (e) {} };
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
const NOGATE = STAGING + DOWN;                          // a set-up test project before the gate
{ const d = fresh("pre1", NOGATE);
  try {
    const r = pre(d);
    report(bad(r).length === 0 && r.length >= 25, "preflight on the set-up test project (read-only transaction): " + r.length + " checks, none STOP or FAIL" + (bad(r).length ? " " + JSON.stringify(bad(r)) : ""));
    report(r.some((x) => x[0] === "OK" && /Looks like the test project/.test(x[2])) && r.some((x) => x[0] === "INFO" && /not applied yet/.test(x[2])), "preflight: identifies the test project and that the gate isn't applied yet");
    const rows = r.map((x) => x.join("|")).join("\n");
    report(!/@example\.test|[0-9a-f]{8}-[0-9a-f]{4}-/.test(rows), "preflight output contains no emails or user ids");
    psql(d, UP); const r2 = pre(d);
    report(bad(r2).length === 0 && r2.some((x) => /already applied/.test(x[2])), "preflight after the gate: still clean, says it's applied");
  } finally { drop(d); } }
{ const d = fresh("pre2", PRODUCTION);
  try { const e = errOf(() => pre(d)); report(/STAGING ONLY/.test(e), "preflight on a database marked production: refuses before any check (STAGING ONLY)"); } finally { drop(d); } }
{ const d = fresh("pre3", NOGATE + "alter table public.weight_log disable row level security; drop policy \"Users can delete their own saved results\" on public.saved_results; grant select on public.profiles to anon; update storage.buckets set public = true where id = 'progress-photos';");
  try {
    const r = pre(d), f = bad(r).map((x) => x[1]).join(", ");
    report(/Row-level security on weight_log/.test(f) && /Own-rows rule on saved_results \(delete\)/.test(f) && /Signed-out access to profiles/.test(f) && /Photo storage bucket/.test(f), "preflight reports each missing protection: " + f);
  } finally { drop(d); } }
{ const d = fresh("guard1", shapes.stub() + shapes.markStaging());   // marked staging, but nothing set up
  try { const e = errOf(() => psql(d, UP)); report(/not the set-up test project/.test(e) && q1(d, "select to_regclass('public.member_invites') is null") === "t", "the gate refuses a project that isn't set up (missing tables named), nothing changed"); } finally { drop(d); } }
{ const d = fresh("atom1", NOGATE + "create function public.member_me() returns text language sql as $$ select 'x' $$;");   // makes the gate fail part-way
  try {
    const e = errOf(() => psql(d, UP));
    const left = q1(d, "select (to_regclass('public.member_invites') is null) and not exists (select 1 from pg_policies where policyname = 'members only') and not exists (select 1 from pg_trigger where tgname = 'member_invites_on_user_delete')");
    report(/return type/.test(e) && left === "t" && q1(d, PROD_BODY) === "t", "the gate failing part-way changes nothing (no table, function, rule or trigger left behind; is_member_id unchanged)");
  } finally { drop(d); } }
{ const d = fresh("rb1", PRODUCTION);
  try { const e = errOf(() => psql(d, DOWN)); report(/STAGING ONLY/.test(e), "rollback refuses a database marked production"); } finally { drop(d); } }
{ const d = fresh("rb2", NOGATE);
  try { asPg(["psql", "-X", "-v", "ON_ERROR_STOP=1", d], DOWN); report(true, "rollback where the gate isn't applied: runs, says there is nothing to undo"); } catch (e) { report(false, "rollback where the gate isn't applied: " + String(e.stderr || e.message).slice(0, 200)); } finally { drop(d); } }
{ const d = fresh("rb3", STAGING + "create view public.keep_me as select email from public.member_invites;");   // makes the rollback fail part-way
  try {
    const e = errOf(() => psql(d, DOWN));
    const still = q1(d, "select (to_regclass('public.member_invites') is not null) and (select count(*) from pg_policies where policyname = 'members only') >= 3 and exists (select 1 from pg_trigger where tgname = 'member_invites_on_user_delete') and (select prosrc ~ 'member_invites' from pg_proc where oid = to_regprocedure('public.is_member_id(uuid)'))");
    report(/depend/.test(e) && still === "t", "rollback failing part-way changes nothing (the invite rule is still fully in place)");
  } finally { drop(d); } }

// database marked production: refused, nothing changed
const PDB = DB + "_prod";
try {
  asPg(["createdb", PDB]); psql(PDB, PRODUCTION);
  let refused = false; try { psql(PDB, UP); } catch (e) { refused = /STAGING ONLY/.test(String(e.stderr || e.message)); }
  report(refused && q1(PDB, "select to_regclass('public.member_invites') is null") === "t" && q1(PDB, PROD_BODY) === "t", "the gate refuses a database marked production and changes nothing");
} finally { try { asPg(["dropdb", PDB]); } catch (e) {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
