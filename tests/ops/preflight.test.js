// supabase/ops/preflight_production.sql on throwaway LOCAL Postgres databases (never a Supabase project):
//   bare      an empty database (no auth, storage, marker or migration history: every optional section says absent);
//   stub      tests/habits/supabase-stub.sql only (empty auth.users and storage);
//   production  the production-only shape (tests/lib/schema-shapes.js) marked 'production', with seeded rows, a
//             migration-history table, a bucket with objects and a stand-in cron.job table.
// On each: psql with ON_ERROR_STOP exits 0 and prints the expected rows. Then it proves the file cannot write: a
// write placed inside it (before its closing rollback) fails with "read-only transaction", and a normal run leaves
// pg_dump (schema and data) byte-identical. Run: node tests/ops/preflight.test.js (skips without a local Postgres;
// with CI, REQUIRE_PG or REQUIRE_DB set, a missing Postgres fails with "FAIL: Postgres required").
"use strict";
const { execFileSync } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message) || "error"; } };
const FILE = "supabase/ops/preflight_production.sql";
const SQL = read(FILE);
// Runs the file exactly as Tony does (psql -v ON_ERROR_STOP=1 -f), unaligned and tab-separated, and returns
// { "section|item": value }. Throws (non-zero exit) if any statement fails.
const run = (db, sql = SQL) => {
  const out = asPg(["psql", "-q", "-X", "-tA", "-F", "\t", "-v", "ON_ERROR_STOP=1", db], sql);
  const rows = {};
  for (const line of out.split("\n").filter(Boolean)) { const [s, i, ...v] = line.split("\t"); rows[s + "|" + i] = v.join("\t"); }
  return rows;
};

// 1. The file's shape: one read-only transaction, rolled back, with nothing in it that writes.
const code = SQL.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
const statements = code.split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
report(/^begin transaction read only$/i.test(statements[0]), "the first statement is: begin transaction read only");
report(/^rollback$/i.test(statements[statements.length - 1]), "the last statement is: rollback");
report(statements.length === 4 && /^set local statement_timeout/i.test(statements[1]) && /^with /i.test(statements[2]),
  "in between, only a local statement timeout and one select (" + statements.length + " statements)");
const writeWord = code.match(/\b(insert|update|delete|merge|create|drop|alter|grant|revoke|truncate|copy|commit|vacuum|call|do|lock|refresh|reindex|cluster|comment|security|nextval|setval|set_config|pg_terminate_backend|pg_cancel_backend|dblink)\b/i);
report(!writeWord, "no statement or function that writes appears outside comments" + (writeWord ? " (found '" + writeWord[1] + "')" : ""));
report(/query_to_xml\(format\('select count\(\*\) as n from public\.%I'/.test(SQL), "row counts come from the catalog, one count(*) per public table");

const SEED_PROD = `
insert into bm_private.environment values (true, 'production');
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, name text);
insert into supabase_migrations.schema_migrations (version) values ('20261204000000'), ('20261202000000'), ('20261203120000'), ('20261203000000');
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'a&b@example.test'), ('bbbbbbbb-0000-0000-0000-00000000000b', 'b@example.test');
insert into public.profiles (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a'), ('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', date '2026-01-01', 80, 'kg'), ('aaaaaaaa-0000-0000-0000-00000000000a', date '2026-01-02', 79.5, 'kg'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', date '2026-01-01', 150, 'lb');
-- the photos migration (20261220000400) creates this bucket in the production shape; the seed only makes sure it is there
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('progress-photos', 'progress-photos', false, 4194304, '{image/jpeg,image/png}') on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values ('progress-photos', 'aaaaaaaa-0000-0000-0000-00000000000a/1.jpg'), ('progress-photos', 'aaaaaaaa-0000-0000-0000-00000000000a/2.jpg');
-- a stand-in for pg_cron's job table (the shape the file reads: jobname, active)
create schema cron;
create table cron.job (jobid serial primary key, jobname text, active boolean);
insert into cron.job (jobname, active) values ('ops-retention', false), ('ops-check', true);
`;
const SHAPES = [
  ["bare", () => "", "bm_preflight_bare_" + process.pid],
  ["stub", () => shapes.stub(), "bm_preflight_stub_" + process.pid],
  ["production", () => shapes.production() + SEED_PROD, "bm_preflight_prod_" + process.pid],
];
const dump = (db) => asPg(["pg_dump", "--no-owner", "--restrict-key=preflighttest", db]).replace(/^--.*$/gm, "");
const dumpPlain = (db) => { try { return dump(db); } catch (e) { return asPg(["pg_dump", "--no-owner", db]).replace(/^--.*$/gm, ""); } };

for (const [name, build, DB] of SHAPES) {
  console.log(name + " (" + DB + ")");
  try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {}
  try {
    asPg(["createdb", DB]);
    if (build()) psql(DB, build());
    let rows = {};
    const err = errOf(() => { rows = run(DB); });
    report(err === "", name + ": psql -v ON_ERROR_STOP=1 runs the whole file with exit 0" + (err ? ": " + err.slice(0, 300) : ""));
    const v = (k) => rows[k];
    report(v("preflight|transaction_read_only") === "on", name + ": it reports its own transaction as read only");
    report(v("server|server_version") === q1(DB, "show server_version"), name + ": server_version matches the server (" + v("server|server_version") + ")");
    report(/^PostgreSQL /.test(v("server|version") || ""), name + ": version() is reported");
    report(v("extension|plpgsql") === q1(DB, "select extversion from pg_extension where extname = 'plpgsql'"), name + ": installed extensions are listed with versions (plpgsql " + v("extension|plpgsql") + ")");
    const tables = q1(DB, "select coalesce(string_agg(tablename, ',' order by tablename), '') from pg_tables where schemaname = 'public'").split(",").filter(Boolean);
    report(v("public table rows|(public tables)") === String(tables.length), name + ": it counts " + tables.length + " public table(s)");
    const counts = tables.map((t) => [t, v("public table rows|" + t), q1(DB, `select count(*) from public."${t}"`)]);
    report(counts.every(([, got, want]) => got === want), name + ": every public table has its exact row count" + (counts.length ? " (" + counts.map(([t, g]) => t + " " + g).join(", ") + ")" : ""));
    if (name === "bare") {
      report(v("migration versions|supabase_migrations.schema_migrations") === "(table absent)", "bare: no migration history table, reported as absent");
      report(v("auth users|auth.users") === "(table absent)", "bare: no auth.users, reported as absent");
      report(v("storage bucket|(storage.buckets)") === "(table absent)" && v("storage objects|(storage.objects)") === "(table absent)", "bare: no storage schema, reported as absent");
      report(v("cron jobs|cron.job") === "(pg_cron not installed)", "bare: no pg_cron, reported as not installed");
      report(v("environment marker|bm_private.environment") === "(table absent)", "bare: no marker table, reported as absent");
    }
    if (name === "stub") {
      report(v("auth users|auth.users") === "0", "stub: auth.users is counted (0)");
      report(v("storage bucket|(storage.buckets)") === "0 bucket(s)" && v("storage objects|(storage.objects)") === "0 object(s)", "stub: an empty storage schema reads 0 buckets and 0 objects");
      report(v("migration versions|supabase_migrations.schema_migrations") === "(table absent)" && v("environment marker|bm_private.environment") === "(table absent)", "stub: no migration history and no marker table");
    }
    if (name === "production") {
      report(v("migration versions|supabase_migrations.schema_migrations") === "20261202000000, 20261203000000, 20261203120000, 20261204000000", "production: the applied migration versions, sorted (" + v("migration versions|supabase_migrations.schema_migrations") + ")");
      report(v("environment marker|bm_private.environment") === "production", "production: the marker reads production");
      report(v("auth users|auth.users") === "2", "production: auth.users count is 2 (no emails or ids are printed)");
      report(!Object.values(rows).some((x) => /example\.test|aaaaaaaa-/.test(x)), "production: no email address or user id appears anywhere in the output");
      report(v("public table rows|profiles") === "2" && v("public table rows|weight_log") === "3" && v("public table rows|saved_results") === "0", "production: profiles 2, weight_log 3, saved_results 0");
      report(v("storage bucket|(storage.buckets)") === "1 bucket(s)", "production: one bucket");
      const b = JSON.parse(v("storage bucket|progress-photos") || "{}");
      report(b.public === false && b.file_size_limit === 4194304 && JSON.stringify(b.allowed_mime_types) === '["image/jpeg","image/png"]', "production: the bucket's public flag, size limit and types are shown (" + v("storage bucket|progress-photos") + ")");
      report(v("storage objects|(storage.objects)") === "2 object(s)" && v("storage objects|progress-photos") === "2", "production: storage objects are counted in total and per bucket");
      report(v("cron jobs|cron.job") === "ops-check, ops-retention (inactive)", "production: cron jobs by name, inactive ones marked (" + v("cron jobs|cron.job") + ")");
      psql(DB, "delete from bm_private.environment;");
      report(run(DB)["environment marker|bm_private.environment"] === "(no row)", "production: an empty marker table reads (no row)");
      psql(DB, "insert into bm_private.environment values (true, 'production');");
    }

    // 2. It cannot write. A write placed inside the file (just before its closing rollback) is refused by Postgres.
    const withWrite = (stmt) => { const s = SQL.replace(/\nrollback;\s*$/, "\n" + stmt + "\nrollback;\n"); if (s === SQL) throw new Error("closing rollback not found"); return s; };
    const target = name === "production" ? "insert into public.weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-00000000000a', date '2026-01-03', 79, 'kg');" : "insert into preflight_probe values (1);";
    if (name !== "production") psql(DB, "create table preflight_probe (x int);");
    const before = dumpPlain(DB);
    const e1 = errOf(() => run(DB, withWrite(target)));
    report(/read-only transaction/.test(e1), name + ": an INSERT inside the file fails: cannot execute INSERT in a read-only transaction");
    const e2 = errOf(() => run(DB, withWrite("create table public.preflight_should_not_exist (x int);")));
    report(/read-only transaction/.test(e2), name + ": a CREATE TABLE inside the file fails the same way");
    const e3 = errOf(() => run(DB, withWrite("select set_config('transaction_read_only', 'off', true);")));
    report(e3 !== "", name + ": switching the transaction back to read-write from inside the file is refused too");
    run(DB);
    report(dumpPlain(DB) === before, name + ": after these runs, pg_dump (schema and data) is byte-identical");
    report(q1(DB, "select to_regclass('public.preflight_should_not_exist') is null") === "t", name + ": the table the injected CREATE named does not exist");
  } catch (e) { report(false, name + ": error: " + String(e.stderr || e.message).slice(0, 600)); }
  finally { try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {} }
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
