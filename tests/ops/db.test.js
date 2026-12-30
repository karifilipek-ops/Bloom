// The ops schema (supabase/migrations/20261220000100_ops.sql) and the ops cron scripts (supabase/ops/ops_cron_*.sql)
// on throwaway LOCAL Postgres databases. Never a Supabase project. Run: node tests/ops/db.test.js
// (skips when there's no local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a missing Postgres fails with
// "FAIL: Postgres required"). Schemas are built only as tests/lib/schema-shapes.js's production shape.
//   (a) the migrations need no pg_cron or pg_net, apply twice, and none of them calls cron.schedule
//   (b)-(e) tests/ops/db.test.sql: exposure, the hourly cap, ops.ops_check() alerts, ops.ops_retention()
//   (f) ops_cron_enable.sql / ops_cron_disable.sql: marker guard, pg_cron required, the job set, idempotent, disable
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const DB = "bm_ops_db_" + process.pid;
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", "-v", "ON_ERROR_STOP=1", db, "-c", sql]).trim();
// stdout and stderr together (NOTICE lines go to stderr)
const both = (db, sql) => { const { spawnSync } = require("child_process"); const a = ["psql", "-X", "-v", "ON_ERROR_STOP=1", db]; const r = process.getuid && process.getuid() === 0 ? spawnSync("su", ["postgres", "-c", a.map((x) => `'${x}'`).join(" ")], { input: sql, encoding: "utf8" }) : spawnSync(a[0], a.slice(1), { input: sql, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout + r.stderr; };
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
const fresh = (name, sql) => { const d = DB + "_" + name; asPg(["createdb", d]); if (sql) psql(d, "set client_min_messages = warning;\n" + sql); return d; };
const drop = (d) => { try { asPg(["dropdb", d]); } catch (e) {} };
const OPS = "supabase/migrations/20261220000100_ops.sql";
const ENABLE = read("supabase/ops/ops_cron_enable.sql"), DISABLE = read("supabase/ops/ops_cron_disable.sql");
const CRON = read("tests/lib/cron-stub.sql");
// the production shape without the Habits migrations (20261220000500-0900): the cases below that put stand-ins for
// Habits objects (habit_dispatch, habit_cleanup) in place use it; the full shape is shapes.production()
const noHabits = () => shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => !/_habits(_[a-z_]+)?\.sql$/.test(f)));
const MARK = (name) => `insert into bm_private.environment values (true, '${name}');`;
const jobs = (db) => q1(db, "select coalesce(string_agg(jobname || ' ' || schedule, ', ' order by jobname collate \"C\"), '') from cron.job");
const opsShape = (db) => q1(db, "select string_agg(c.relname || ':' || c.relkind::text, ',' order by c.relname collate \"C\") from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ops'") + "|" +
  q1(db, "select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(array_to_string(p.proacl, ' '), ''), ',' order by p.oid::regprocedure::text collate \"C\") from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'ops' or p.proname like 'ops\\_%'");

// ===== (a) the migrations need no pg_cron or pg_net, apply twice, and schedule nothing =====
console.log("(a) migrations");
{
  const d = fresh("a", read("tests/habits/supabase-stub.sql"));
  try {
    report(q1(d, "select to_regnamespace('cron') is null and to_regnamespace('net') is null") === "t", "(a) the stub has no cron and no net schema");
    psql(d, "set client_min_messages = warning;\n" + shapes.join(shapes.migrationFiles()));
    report(q1(d, "select to_regnamespace('ops') is not null and to_regprocedure('ops.ops_check()') is not null and to_regprocedure('public.ops_health()') is not null") === "t",
      "(a) supabase/migrations applies on the stub (no pg_cron, no pg_net): ops schema and entry points present");
    report(q1(d, "select to_regclass('public.habit_dispatch') is not null and to_regnamespace('cron') is null") === "t", "(a) the Habits migrations are in the folder too and need no pg_cron (habit_dispatch present, no cron schema)");
    const once = opsShape(d);
    psql(d, "set client_min_messages = warning;\n" + read(OPS));
    report(opsShape(d) === once, "(a) the ops migration applies a second time and changes nothing (tables, functions, grants)");
    psql(d, "set client_min_messages = warning;\n" + shapes.join(shapes.migrationFiles()));
    report(opsShape(d) === once, "(a) the whole migrations folder applies a second time");
    report(q1(d, "select to_regnamespace('cron') is null") === "t", "(a) and still no cron schema afterwards (nothing tried to schedule)");
  } catch (e) { report(false, "(a) error: " + String(e.stderr || e.message).slice(0, 400)); }
  finally { drop(d); }
  const calls = shapes.migrationFiles().flatMap((f) => read(f).split("\n").map((l, i) => [f, i + 1, l]).filter(([, , l]) => /cron\.schedule/.test(l)));
  report(calls.length === 0, "(a) no file in supabase/migrations mentions cron.schedule" + (calls.length ? ": " + calls.map(([f, n]) => f + ":" + n).join(", ") : ""));
  const one = read(OPS);
  report(/^\s*begin\s*;/im.test(one) === false && /^\s*commit\s*;/im.test(one) === false, "(a) the ops migration has no begin/commit of its own (the CLI runs each file as one transaction)");
}

// ===== (b)-(e) tests/ops/db.test.sql =====
console.log("(b)-(e) db.test.sql");
{
  const d = fresh("sql", noHabits() + "\n" + MARK("staging"));
  try {
    const out = psql(d, read("tests/ops/db.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
    const rows = out.trim().split("\n").filter((l) => l.startsWith("R|"));
    rows.forEach((l) => report(l.slice(2, 3) === "t", l.slice(4)));
    report(rows.length >= 40, "db.test.sql ran its checks (" + rows.length + ")");
  } catch (e) { report(false, "db.test.sql error: " + String(e.stderr || e.message).slice(0, 600)); }
  finally { drop(d); }
}

// ===== (f) ops_cron_enable.sql / ops_cron_disable.sql =====
console.log("(f) ops cron scripts");
{
  const d = fresh("f1", shapes.production() + "\n" + CRON);          // no marker row
  try {
    const e = errOf(() => psql(d, ENABLE));
    report(/UNMARKED/.test(e) && jobs(d) === "", "(f) enable refuses a database whose marker table has no row, and schedules nothing");
    report(/UNMARKED/.test(errOf(() => psql(d, DISABLE))), "(f) disable refuses it too");
  } catch (e) { report(false, "(f) error: " + String(e.stderr || e.message).slice(0, 400)); } finally { drop(d); }
}
{
  const d = fresh("f2", read("tests/habits/supabase-stub.sql") + CRON);  // no marker table at all
  try {
    const e = errOf(() => psql(d, ENABLE));
    report(/UNMARKED/.test(e) && jobs(d) === "", "(f) enable refuses an unmarked database (no bm_private.environment), and schedules nothing");
  } catch (e) { report(false, "(f) error: " + String(e.stderr || e.message).slice(0, 400)); } finally { drop(d); }
}
{
  const d = fresh("f3", shapes.production() + "\n" + MARK("staging"));   // marked, but no pg_cron
  try {
    const before = q1(d, "select count(*) from pg_namespace") + "|" + q1(d, "select count(*) from pg_proc");
    const e = errOf(() => psql(d, ENABLE));
    report(/pg_cron is required: enable it in Database -> Extensions, then re-run/.test(e), "(f) without a cron schema enable raises 'pg_cron is required ...'");
    report(q1(d, "select count(*) from pg_namespace") + "|" + q1(d, "select count(*) from pg_proc") === before && q1(d, "select to_regnamespace('cron') is null") === "t", "(f) and changes nothing");
    report(/pg_cron is required/.test(errOf(() => psql(d, DISABLE))), "(f) disable without pg_cron raises the same message");
  } catch (e) { report(false, "(f) error: " + String(e.stderr || e.message).slice(0, 400)); } finally { drop(d); }
}
{
  const d = fresh("f4", noHabits() + "\n" + CRON + "\n" + MARK("staging"));
  try {
    psql(d, "select cron.schedule('habits-dispatch', '* * * * *', 'select 1');");   // the push scheduler's job is never touched
    const out = both(d, "set client_min_messages = notice;\n" + ENABLE);
    report(jobs(d) === "habits-dispatch * * * * *, ops-check */5 * * * *, ops-retention 41 3 * * *", "(f) marker 'staging', no habit_cleanup(): exactly ops-check (*/5) and ops-retention (41 3) added (" + jobs(d) + ")");
    report(q1(d, "select string_agg(btrim(command), ' | ' order by jobname collate \"C\") from cron.job where jobname like 'ops-%'") === "select ops.ops_check() | select ops.ops_retention()", "(f) the jobs call ops.ops_check() and ops.ops_retention()");
    report(/NOTICE:\s+habit_cleanup\(\) not installed yet; re-run after the Habits migrations/.test(out), "(f) a NOTICE says habit_cleanup() is not installed yet");
    psql(d, "create function public.habit_cleanup() returns void language sql as $$ select $$;");
    psql(d, ENABLE);
    const three = "habits-cleanup 17 4 * * *, habits-dispatch * * * * *, ops-check */5 * * * *, ops-retention 41 3 * * *";
    report(jobs(d) === three, "(f) with habit_cleanup() present: exactly ops-check, ops-retention and habits-cleanup (17 4) (" + jobs(d) + ")");
    const ids = q1(d, "select count(*) from cron.job");
    psql(d, ENABLE);
    report(jobs(d) === three && q1(d, "select count(*) from cron.job") === ids, "(f) running enable again leaves the same set");
    psql(d, DISABLE);
    report(jobs(d) === "habits-dispatch * * * * *", "(f) disable removes ops-check, ops-retention and habits-cleanup (and leaves habits-dispatch)");
    psql(d, DISABLE);
    report(jobs(d) === "habits-dispatch * * * * *", "(f) disable runs again safely");
  } catch (e) { report(false, "(f) error: " + String(e.stderr || e.message).slice(0, 400)); } finally { drop(d); }
}
{
  const d = fresh("f5", shapes.production() + "\n" + CRON + "\n" + MARK("production"));
  try {
    psql(d, ENABLE);
    report(jobs(d) === "habits-cleanup 17 4 * * *, ops-check */5 * * * *, ops-retention 41 3 * * *", "(f) marker 'production' (Track A, no habits-dispatch): enable schedules exactly the C7 production set: ops-check, ops-retention, habits-cleanup (" + jobs(d) + ")");
  } catch (e) { report(false, "(f) error: " + String(e.stderr || e.message).slice(0, 400)); } finally { drop(d); }
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
