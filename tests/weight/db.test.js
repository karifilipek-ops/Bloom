// The weight log in a real database: the future-date guard (supabase/migrations/20261219000000_weight_log_guards.sql),
// the date bounds, row-level security between two accounts and account deletion, on throwaway LOCAL Postgres
// databases built as the production shape and the staging shape (tests/lib/schema-shapes.js). Never a Supabase
// project. Run: node tests/weight/db.test.js (skips when there's no local Postgres; with CI, REQUIRE_PG or REQUIRE_DB
// set, a missing Postgres fails with "FAIL: Postgres required"). Database names end with this process's pid.
"use strict";
const { execFileSync } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const GUARD = "supabase/migrations/20261219000000_weight_log_guards.sql";
// The date-guard check (also TONY-CHECKLIST S11): BEFORE triggers only (t.tgtype & 2 = 2) on weight_log whose function
// mentions logged_on. AFTER triggers are left out: Habits' XP trigger (weight_log_xp) reads logged_on but guards nothing.
const ONE_TRIGGER = "select string_agg(t.tgname::text, ',' order by t.tgname) from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.weight_log'::regclass and not t.tgisinternal and t.tgtype & 2 = 2 and p.prosrc ilike '%logged_on%'";
const SHAPES = [
  ["production", () => shapes.production() + "\ninsert into bm_private.environment values (true, 'production');", "bm_weight_" + process.pid],
  ["staging", () => shapes.staging(), "bm_weight_staging_" + process.pid],
];

report(shapes.migrationFiles().includes(GUARD), "the guard migration is in supabase/migrations (production shape)");
report(shapes.stagingFiles().includes(GUARD), "and in the staging build's parts list (setup-all.sql)");
report(read("supabase/staging/setup-all.sql").includes(read(GUARD).trim()), "setup-all.sql contains the guard migration, as generated");

for (const [name, build, DB] of SHAPES) {
  console.log(name + " shape (" + DB + ")");
  try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {}
  try {
    asPg(["createdb", DB]);
    psql(DB, build());
    report(q1(DB, ONE_TRIGGER) === "weight_log_date_guard", name + ": exactly one BEFORE trigger on weight_log mentions logged_on, weight_log_date_guard");
    if (name === "staging") report(q1(DB, "select count(*) from pg_trigger where tgrelid = 'public.weight_log'::regclass and tgname = 'weight_log_xp' and tgtype & 2 = 0") === "1", name + ": (Habits' AFTER trigger weight_log_xp is there and is not counted as a date guard)");
    psql(DB, read(GUARD) + "\n" + read(GUARD));
    report(q1(DB, ONE_TRIGGER) === "weight_log_date_guard" && q1(DB, "select count(*) from pg_trigger where tgrelid = 'public.weight_log'::regclass and tgname = 'weight_log_date_guard'") === "1",
      name + ": the migration runs twice more safely, still one guard trigger");
    const out = psql(DB, read("tests/lib/consent-helper.sql") + read("tests/weight/db.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
    const rows = out.trim().split("\n").filter((l) => l.startsWith("R|"));
    rows.forEach((l) => report(l.slice(2, 3) === "t", name + ": " + l.slice(4)));
    report(rows.length === 22, name + ": every check in db.test.sql ran (" + rows.length + ")");
  } catch (e) { report(false, name + ": error: " + String(e.stderr || e.message).slice(0, 600)); }
  finally { try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {} }
}
// The staging seed Tony runs (tests/fixtures/weight/seed-1200.sql): 1,200 weigh-ins for one named account, staging only.
{
  const SEED = read("tests/fixtures/weight/seed-1200.sql");
  const named = (email) => SEED.replace(/'replace-with-the-test-account@example\.com';(\s+-- EMAIL)/, "'" + email + "';$1");
  const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
  const S = "bm_weight_seed_" + process.pid, P = "bm_weight_seedprod_" + process.pid;
  try {
    asPg(["createdb", S]); psql(S, shapes.staging());
    // Habits open here (staging's test accounts can use it), so the seed's weigh-ins earn XP and the Undo check below has XP to remove
    psql(S, "update public.habit_config set mode = 'everyone'");
    psql(S, "insert into auth.users (id, email, email_confirmed_at) values ('cccccccc-0000-0000-0000-00000000000c', 'seed@example.test', now()), ('dddddddd-0000-0000-0000-00000000000d', 'other@example.test', now()); insert into public.weight_log (user_id, logged_on, weight, unit) values ('dddddddd-0000-0000-0000-00000000000d', date '2026-01-01', 150, 'lb');");
    // staging runs Habits in testers mode: only a Habits tester's weigh-ins earn XP, so the seeded accounts are testers
    const tester = (uid) => psql(S, "insert into public.habit_testers (user_id) values ('" + uid + "') on conflict do nothing");
    tester("cccccccc-0000-0000-0000-00000000000c");
    report(/No account with the email/.test(errOf(() => psql(S, SEED))) && q1(S, "select count(*) from public.weight_log") === "1", "seed-1200: refuses until the EMAIL line names an account, nothing changed");
    report(/already has its own weigh-ins/.test(errOf(() => psql(S, named("other@example.test")))) && q1(S, "select count(*) from public.weight_log") === "1", "seed-1200: refuses an account that has its own weigh-ins");
    psql(S, named("seed@example.test")); psql(S, named("seed@example.test"));
    const got = q1(S, "select count(*) || '|' || (max(logged_on) = (now() at time zone 'utc')::date) || '|' || (min(logged_on) = (now() at time zone 'utc')::date - 1199) || '|' || count(distinct logged_on) from public.weight_log where user_id = 'cccccccc-0000-0000-0000-00000000000c'");
    report(got === "1200|true|true|1200" && q1(S, "select count(*) from public.weight_log") === "1201", "seed-1200: 1,200 daily weigh-ins ending today (UTC) for the named account only, and a second run adds nothing (" + got + ")");
    // the TODAY line: a run with a local date set ends on that date (an empty throwaway account)
    const today = (email, d) => named(email).replace(/v_local_today date := null;(\s+-- TODAY)/, "v_local_today date := date '" + d + "';$1");
    psql(S, "insert into auth.users (id, email, email_confirmed_at) values ('eeeeeeee-0000-0000-0000-00000000000e', 'local@example.test', now())");
    tester("eeeeeeee-0000-0000-0000-00000000000e");
    const local = q1(S, "select ((now() at time zone 'utc')::date - 1)::text");
    psql(S, today("local@example.test", local));
    const got2 = q1(S, "select count(*) || '|' || max(logged_on) || '|' || min(logged_on) from public.weight_log where user_id = 'eeeeeeee-0000-0000-0000-00000000000e'");
    report(got2 === "1200|" + local + "|" + q1(S, "select (date '" + local + "' - 1199)::text"), "seed-1200: with the TODAY line set (" + local + "), the 1,200 weigh-ins end on that date (" + got2 + ")");
    report(/v_today := coalesce\(v_local_today, \(now\(\) at time zone 'utc'\)::date\)/.test(SEED) && /v_local_today date := null;\s+-- TODAY:/.test(SEED), "seed-1200: the TODAY line ships as null (today in UTC)");
    // the Undo block: removes the seeded weigh-ins and the Habits XP they earned, nothing else
    const xp = (uid) => q1(S, "select count(*) from public.habit_xp_rewards where user_id = '" + uid + "' and kind = 'weight'");
    const before = xp("cccccccc-0000-0000-0000-00000000000c");
    const m = SEED.match(/^-- do \$undo\$[\s\S]*?^-- end \$undo\$;/m);
    report(!!m, "seed-1200: the file ends with a commented Undo block");
    const undo = (m ? m[0] : "").split("\n").map((l) => l.replace(/^-- ?/, "")).join("\n")
      .replace(/'replace-with-the-test-account@example\.com';(\s+-- UNDO-EMAIL)/, "'seed@example.test';$1");
    psql(S, undo);
    report(+before > 0 && xp("cccccccc-0000-0000-0000-00000000000c") === "0" && q1(S, "select count(*) from public.weight_log where user_id = 'cccccccc-0000-0000-0000-00000000000c'") === "0",
      "seed-1200: Undo removes the account's seeded weigh-ins and the Habits XP they earned (" + before + " XP rows before, 0 after)");
    report(q1(S, "select count(*) from public.weight_log where user_id <> 'cccccccc-0000-0000-0000-00000000000c'") === "1201" && +xp("eeeeeeee-0000-0000-0000-00000000000e") > 0,
      "seed-1200: Undo leaves every other account's weigh-ins and XP alone");
    asPg(["createdb", P]); psql(P, shapes.production() + "\ninsert into bm_private.environment values (true, 'production');");
    report(/STAGING ONLY/.test(errOf(() => psql(P, named("seed@example.test")))), "seed-1200: refuses a database marked production");
  } catch (e) { report(false, "seed-1200: error: " + String(e.stderr || e.message).slice(0, 400)); }
  finally { for (const d of [S, P]) { try { asPg(["dropdb", "--if-exists", d]); } catch (e) {} } }
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
