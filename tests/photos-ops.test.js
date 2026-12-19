// The staging photo sweep scheduler, supabase/ops/photos_sweep_enable.sql and photos_sweep_disable.sql, on throwaway
// LOCAL Postgres databases (never a Supabase project). pg_cron, pg_net and Vault are stood in for by a minimal stub
// (cron.job + cron.schedule/unschedule, net.http_post recording each call, vault.decrypted_secrets) created here.
// Checks: the scripts refuse every database not marked 'staging' and schedule nothing; on staging they schedule
// exactly one 'photos-sweep' job whose command POSTs to <url>/api/photos/sweep with the CRON_SECRET bearer and the
// bypass header; a second run still leaves one job; disable removes it; neither file is a migration or a staging part.
// Run: node tests/photos-ops.test.js (skips without a local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a missing
// Postgres fails with "FAIL: Postgres required"). Database names end with this process's pid.
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const psqlNoStop = (db, sql) => asPg(["psql", "-q", "-X", "-tA", db], sql);   // psql's default: carries on after an error
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
const ENABLE = read("supabase/ops/photos_sweep_enable.sql"), DISABLE = read("supabase/ops/photos_sweep_disable.sql");
const CRON = "test-cron-secret-0123456789abcdef", BYPASS = "test-bypass-token-abcdef";

// pg_cron / pg_net / Vault stand-ins. cron.schedule here always INSERTS (real pg_cron replaces a job of the same
// name), so a second enable run only stays at one job because the script unschedules first.
const STUB = `
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text, schedule text not null, command text not null, active boolean not null default true);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
  $$ insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
create function cron.unschedule(job_id bigint) returns boolean language sql as
  $$ with d as (delete from cron.job where jobid = job_id returning 1) select exists (select 1 from d) $$;
create schema net;
create table net.calls (id bigserial primary key, url text, headers jsonb, body jsonb, timeout_ms int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as $$ insert into net.calls (url, headers, body, timeout_ms) values (url, headers, body, timeout_milliseconds) returning id $$;
create schema vault;
create table vault.store (name text primary key, secret text not null);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.store;
create function vault.create_secret(new_secret text, new_name text) returns uuid language sql as
  $$ insert into vault.store values (new_name, new_secret); select gen_random_uuid() $$;`;
const MARKER = (name) => `create schema bm_private; create table bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging')));` + (name ? ` insert into bm_private.environment values (true, '${name}');` : "");
const SECRETS = (bypass) => `select vault.create_secret('https://staging.example.test', 'photos_sweep_url');
select vault.create_secret('${CRON}', 'photos_sweep_cron_secret');
select vault.create_secret('${bypass}', 'photos_sweep_vercel_bypass');`;
const JOBS = "select count(*) from cron.job";
const SWEEP_JOBS = "select count(*) from cron.job where jobname = 'photos-sweep'";

const dbs = [];
function fresh(tag, sql) {
  const db = "bm_photos_ops_" + tag + "_" + process.pid; dbs.push(db);
  try { asPg(["dropdb", "--if-exists", db]); } catch (e) {}
  asPg(["createdb", db]); psql(db, STUB + "\n" + sql); return db;
}

try {
  console.log("refuses every database not marked staging, and schedules nothing");
  const cases = [
    ["empty", "", /Run setup-all\.sql on a brand-new project first/, "a brand-new database with no marker"],
    ["unmarked", "create table public.profiles (id uuid primary key);\n" + SECRETS(BYPASS), /UNMARKED existing database/, "an existing database with no marker (public.profiles, no bm_private.environment)"],
    ["norow", MARKER(null) + "\n" + SECRETS(BYPASS), /STAGING ONLY/, "a marker table with no row"],
    ["prod", MARKER("production") + "\n" + SECRETS(BYPASS), /STAGING ONLY/, "a database marked 'production'"],
  ];
  for (const [tag, sql, want, label] of cases) {
    const db = fresh(tag, sql);
    const e1 = errOf(() => psql(db, ENABLE)), e2 = errOf(() => psql(db, DISABLE));
    report(want.test(e1) && q1(db, JOBS) === "0" && q1(db, "select count(*) from net.calls") === "0", "enable refuses " + label + "; no job is scheduled");
    report(want.test(e2), "disable refuses " + label + " too");
  }
  {
    const db = fresh("prodnostop", MARKER("production") + "\n" + SECRETS(BYPASS));
    try { psqlNoStop(db, ENABLE); } catch (e) {}
    report(q1(db, JOBS) === "0" && q1(db, "select count(*) from net.calls") === "0", "run WITHOUT ON_ERROR_STOP on a 'production'-marked database, enable still schedules nothing");
  }
  {
    const db = fresh("prodjob", MARKER("production") + "\n" + SECRETS(BYPASS) + "\nselect cron.schedule('photos-sweep', '0 0 * * *', 'select 1');");
    errOf(() => psql(db, DISABLE));
    report(q1(db, SWEEP_JOBS) === "1", "disable on a 'production'-marked database leaves its cron jobs alone");
  }

  console.log("staging");
  {
    const db = fresh("nosecrets", MARKER("staging"));
    const e = errOf(() => psql(db, ENABLE));
    report(/Create the three Vault secrets first/.test(e) && q1(db, JOBS) === "0", "staging without the Vault secrets: refuses with what to create, schedules nothing");
  }
  {
    const db = fresh("badurl", MARKER("staging") + `\nselect vault.create_secret('https://staging.example.test/api/photos/sweep', 'photos_sweep_url'); select vault.create_secret('${CRON}', 'photos_sweep_cron_secret'); select vault.create_secret('', 'photos_sweep_vercel_bypass');`);
    report(/photos_sweep_url must be the staging address only/.test(errOf(() => psql(db, ENABLE))) && q1(db, JOBS) === "0", "a photos_sweep_url with a path is refused (the script adds /api/photos/sweep itself)");
  }
  {
    const db = fresh("staging", MARKER("staging") + "\n" + SECRETS(BYPASS) + "\nselect cron.schedule('habits-dispatch', '* * * * *', 'select 1');");
    const out = psql(db, ENABLE);
    report(q1(db, SWEEP_JOBS) === "1" && /photos-sweep\|17 4 \* \* \*\|t/.test(out), "enable schedules exactly one 'photos-sweep' job, daily at 17 4 * * *, active");
    const cmd = q1(db, "select command from cron.job where jobname = 'photos-sweep'");
    report(/net\.http_post/.test(cmd) && cmd.includes("/api/photos/sweep") && !cmd.includes(CRON) && !cmd.includes(BYPASS) && !cmd.includes("staging.example.test"),
      "its command calls net.http_post to /api/photos/sweep and reads the URL and secrets from Vault (no value in the job text)");
    psql(db, cmd);
    const call = q1(db, "select url || '|' || (headers->>'authorization') || '|' || coalesce(headers->>'x-vercel-protection-bypass', '-') || '|' || body::text from net.calls order by id desc limit 1");
    report(call === `https://staging.example.test/api/photos/sweep|Bearer ${CRON}|${BYPASS}|{}`, "running the job POSTs to https://<url>/api/photos/sweep with the CRON_SECRET bearer and the bypass header (" + call.replace(CRON, "<cron>").replace(BYPASS, "<bypass>") + ")");
    psql(db, ENABLE);
    report(q1(db, SWEEP_JOBS) === "1" && q1(db, JOBS) === "2", "a second run still leaves exactly one 'photos-sweep' job (and the other job alone)");
    psql(db, DISABLE);
    report(q1(db, SWEEP_JOBS) === "0" && q1(db, "select count(*) from cron.job where jobname = 'habits-dispatch'") === "1", "disable removes the 'photos-sweep' job and leaves the other jobs alone");
    psql(db, DISABLE);
    report(q1(db, SWEEP_JOBS) === "0", "disable runs again safely when the job is already gone");
  }
  {
    const db = fresh("nobypass", MARKER("staging") + "\n" + SECRETS("") + "\ncreate table public.profiles (id uuid primary key);");
    psql(db, ENABLE); psql(db, q1(db, "select command from cron.job where jobname = 'photos-sweep'"));
    const h = q1(db, "select headers::text from net.calls order by id desc limit 1");
    report(!h.includes("x-vercel-protection-bypass") && h.includes("Bearer " + CRON), "an empty bypass secret sends no bypass header (the bearer still goes)");
  }
} catch (e) { report(false, "error: " + String(e.stderr || e.message).slice(0, 600)); }
finally { for (const d of dbs) { try { asPg(["dropdb", "--if-exists", d]); } catch (e) {} } }

console.log("not migrations");
{
  const list = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, "tools/build-staging-setup.mjs"), "--list"], { cwd: ROOT, encoding: "utf8" }));
  report(!list.some((f) => /photos_sweep/.test(f)), "neither file is in build-staging-setup --list");
  report(!fs.readdirSync(path.join(ROOT, "supabase/migrations")).some((f) => /sweep/.test(f)) && !/photos-sweep|photos_sweep/.test(read("supabase/staging/setup-all.sql")), "nor in supabase/migrations or setup-all.sql");
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail || !pass ? 1 : 0);
