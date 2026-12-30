// Database security on the PRODUCTION shape (tests/lib/schema-shapes.js production(): supabase-stub.sql, then
// supabase/migrations/* sorted), on throwaway LOCAL Postgres databases. Never a Supabase project.
//   - delete_my_account() on BOTH schema shapes (tests/members/prod.test.sql, run as one psql script per shape)
//   - every write verb between two accounts and from signed-out visitors (tests/members/prod-security.test.sql)
//   - the limits migration (supabase/migrations/20261218000000_limits.sql): the 1,000 cap with idempotent retries,
//     the calculated_at bound, concurrent sessions at the cap, display_name characters, the cleanup of existing names
//     (it converges, even for names made only of forbidden characters), applying it twice, search_path pinned
//   - supabase/ops/verify_production.sql on the production build: its non-platform rows equal
//     supabase/ops/verify_production.ci.expected, and its limits rows notice a build without the limits migration
// Run: node tests/members/prod.test.js (skips when there's no local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set,
// a missing Postgres fails with "FAIL: Postgres required"). Database names end with this process's pid.
"use strict";
const { execFileSync, spawn } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const pgCmd = (args) => process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)];
const asPg = (args, input) => { const cmd = pgCmd(args); return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
const psqlAsync = (db, sql) => new Promise((resolve) => {
  const cmd = pgCmd(["psql", "-q", "-X", "-tA", "-v", "ON_ERROR_STOP=1", db]);
  const p = spawn(cmd[0], cmd[1], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err })); p.stdin.end(sql);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LIMITS = "supabase/migrations/20261218000000_limits.sql";
const VERIFY = "supabase/ops/verify_production.sql";
const EXPECTED = "supabase/ops/verify_production.ci.expected";
const PRODUCTION = () => shapes.production() + "\ninsert into bm_private.environment values (true, 'production');";
const created = [];
const fresh = (name) => { const d = "bm_members_prod_" + name + "_" + process.pid; try { asPg(["dropdb", "--if-exists", d]); } catch (e) {} asPg(["createdb", d]); created.push(d); return d; };
// verify_production.sql's rows as [check, platform, ok, detail]
const verify = (db) => asPg(["psql", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], "begin transaction read only;\n" + read(VERIFY) + "\nrollback;")
  .trim().split("\n").map((l) => l.split("|")).filter((r) => r.length === 4);

// delete_my_account() as the account's owner calls it, on both schema shapes (checks in tests/members/prod.test.sql)
function deletion() {
  const TEST = read("tests/lib/consent-helper.sql") + read("tests/members/prod.test.sql");   // t_consent(uid) first
  for (const [tag, shape, want] of [["p", PRODUCTION(), 11], ["s", shapes.staging(), 17]]) {
    const name = tag === "p" ? "production-only" : "staging";
    try {
      const db = fresh("del_" + tag);
      const out = psql(db, "set client_min_messages = warning;\n" + shape + "\n" + TEST);
      const lines = out.split("\n").filter((l) => /^[tf]\|/.test(l));
      lines.forEach((l) => report(l[0] === "t", l.slice(2)));
      report(lines.length >= want, name + " build: " + lines.length + " deletion checks ran (at least " + want + ")");
    } catch (e) { report(false, name + " build (deletion): error " + String(e.stderr || e.message).slice(0, 600)); }
  }
}

async function main() {
  deletion();
  report(shapes.migrationFiles().includes(LIMITS), "the limits migration is in supabase/migrations (production shape)");
  report(shapes.stagingFiles().includes(LIMITS), "and in the staging build's parts list (setup-all.sql)");
  report(read("supabase/staging/setup-all.sql").includes(read(LIMITS).trim()), "setup-all.sql contains the limits migration, as generated");
  report(!/weight_log/i.test(read(LIMITS).replace(/^--.*$/gm, "")), "the limits migration's SQL never touches weight_log (its date guard is 20261219000000's)");

  // ===== the production build: write verbs, limits, display_name =====
  const DB = fresh("main");
  try {
    psql(DB, PRODUCTION());
    const out = psql(DB, read("tests/lib/consent-helper.sql") + read("tests/members/prod-security.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
    const rows = out.trim().split("\n").filter((l) => l.startsWith("R|"));
    rows.forEach((l) => report(l.slice(2, 3) === "t", l.slice(4)));
    report(rows.length >= 50, "prod.test.sql ran to the end (" + rows.length + " checks)");
    psql(DB, "drop table t_results cascade; drop function t_ok(boolean, text), t_err(text, text, text, text), t_rows(text), t_no_err(text, text), t_count(text), as_user(uuid), t_consent(uuid);");

    // applying the limits migration again (and again) succeeds and changes nothing
    const before = q1(DB, "select count(*) || ':' || (select count(*) from pg_trigger where tgname = 'bm_20_saved_results_cap') || ':' || (select count(*) from pg_constraint where conname = 'profiles_display_name_chars') from saved_results");
    psql(DB, read(LIMITS) + "\n" + read(LIMITS));
    report(q1(DB, "select count(*) || ':' || (select count(*) from pg_trigger where tgname = 'bm_20_saved_results_cap') || ':' || (select count(*) from pg_constraint where conname = 'profiles_display_name_chars') from saved_results") === before
      && q1(DB, "select convalidated from pg_constraint where conname = 'profiles_display_name_chars'") === "t",
      "applying the limits migration twice more succeeds: same rows, one trigger, one validated constraint (" + before + ")");

    // two sessions at 999 rows, at the same time: exactly one of them gets the 1,000th row
    const C = "cccccccc-0000-0000-0000-000000000003";
    psql(DB, `set role authenticated; select set_config('request.jwt.claim.sub', '${C}', false); insert into saved_results (calculator, client_id) select 'tdee', gen_random_uuid() from generate_series(1, 999);`);
    const one = (tag, hold) => `set role authenticated; select set_config('request.jwt.claim.sub', '${C}', false); begin; insert into saved_results (calculator, client_id) values ('race-${tag}', gen_random_uuid()); select pg_sleep(${hold}); commit;`;
    const first = psqlAsync(DB, one("a", 1.5));
    await sleep(400);
    const second = psqlAsync(DB, one("b", 0));
    const [ra, rb] = await Promise.all([first, second]);
    const count = q1(DB, `select count(*) from saved_results where user_id = '${C}'`);
    report(ra.code === 0 && rb.code !== 0 && /saved_results_limit/.test(rb.err) && count === "1000",
      "two concurrent sessions at 999: the first commits, the second waits for it and is refused (saved_results_limit); the account holds exactly 1,000 (got " + count + ", second: " + (rb.err.trim().split("\n")[0] || "no error") + ")");

    // verify_production.sql on the production build
    const v = verify(DB);
    const got = v.filter((r) => r[1] === "f").map((r) => r.slice(0, 3).join("|")).join("\n");
    const want = read(EXPECTED).trim();
    report(got === want, "verify_production.sql non-platform rows equal verify_production.ci.expected (" + v.length + " rows)");
    if (got !== want) console.log("    got:\n" + v.filter((r) => r[1] === "f").map((r) => "      " + r.join("|")).join("\n"));
    const p8 = ["rls on profiles", "rls on saved_results", "rls on weight_log", "anon has no access to profiles", "anon has no access to saved_results",
      "anon has no access to weight_log", "own-rows policies on profiles", "own-rows policies on saved_results", "own-rows policies on weight_log",
      "delete_my_account is security definer with search_path pinned", "delete_my_account callable by authenticated, not by anon",
      "trigger bm_20_saved_results_cap enabled on saved_results", "saved_results_guard has search_path pinned",
      "constraint profiles_display_name_chars validated", "every function in public and bm_private pins search_path"];
    const missing = p8.filter((c) => !v.some((r) => r[0] === c && r[2] === "t"));
    report(missing.length === 0, "every P8 row is present and ok on the production build" + (missing.length ? " (not ok: " + missing.join("; ") + ")" : ""));
    report(/^-- BEGIN client_functions$/m.test(read(VERIFY)) && /^-- END client_functions$/m.test(read(VERIFY)), "verify_production.sql holds the client_functions allowlist markers");
    // the rows notice a broken production: drop the protections one by one
    psql(DB, "alter table public.weight_log disable row level security; grant select on public.profiles to anon; alter table public.saved_results disable trigger bm_20_saved_results_cap;"
      + " create function public.p8_unpinned() returns int language sql as 'select 1'; grant execute on function public.delete_my_account() to anon;");
    // non-platform rows only (the platform rows, extensions and cron, can't pass on a local database); X5b's broader
    // rows (every table's RLS, anon's table grants, anon's EXECUTE set) notice the same faults
    const bad = verify(DB).filter((r) => r[1] === "f" && r[2] === "f").map((r) => r[0]).sort();
    report(JSON.stringify(bad) === JSON.stringify(["anon has no access to profiles", "authenticated can call only the client_functions list", "delete_my_account callable by authenticated, not by anon",
      "every function in public and bm_private pins search_path", "rls on weight_log", "trigger bm_20_saved_results_cap enabled on saved_results",
      "grants: anon EXECUTE set equals the anon_functions list", "grants: anon has no table, column or sequence privileges in public", "rls: every public table has row level security"].sort()),
      "verify_production.sql flags each broken protection: " + bad.join("; "));
  } catch (e) { report(false, "production build: " + String(e.stderr || e.message).slice(0, 600)); }

  // ===== a production database from before the limits migration: existing names converge =====
  const OLD = fresh("upgrade");
  try {
    const files = shapes.migrationFiles();
    const at = files.indexOf(LIMITS);
    psql(OLD, shapes.stub() + shapes.join(files.slice(0, at)));
    // names that were accepted before (the X1 side door): only forbidden characters, spaces plus one, one embedded
    psql(OLD, `insert into auth.users (id) values ('d0000000-0000-0000-0000-000000000001'), ('d0000000-0000-0000-0000-000000000002'), ('d0000000-0000-0000-0000-000000000003'), ('d0000000-0000-0000-0000-000000000004'), ('d0000000-0000-0000-0000-000000000005');
      insert into public.profiles (user_id, display_name) values
        ('d0000000-0000-0000-0000-000000000001', chr(8238) || chr(7)),
        ('d0000000-0000-0000-0000-000000000002', '  ' || chr(8203) || '  '),
        ('d0000000-0000-0000-0000-000000000003', chr(8238) || 'evil' || chr(7)),
        ('d0000000-0000-0000-0000-000000000004', 'Zoë 💪'),
        ('d0000000-0000-0000-0000-000000000005', null);
      insert into public.saved_results (user_id, calculator, client_id, calculated_at) select 'd0000000-0000-0000-0000-000000000001', 'tdee', gen_random_uuid(), now() + interval '30 days' from generate_series(1, 1003);`);
    psql(OLD, shapes.join(files.slice(at)) + "\ninsert into bm_private.environment values (true, 'production');");
    const names = q1(OLD, "select string_agg(coalesce(display_name, '<null>'), ',' order by user_id) from public.profiles");
    report(names === "<null>,<null>,evil,Zoë 💪,<null>", "upgrade: the migration applies over existing bad names; all-forbidden and spaces-only names become NULL, '\\u202Eevil\\u0007' becomes 'evil', clean names untouched (" + names + ")");
    report(q1(OLD, "select convalidated from pg_constraint where conname = 'profiles_display_name_chars'") === "t", "upgrade: the constraint ends up validated");
    report(q1(OLD, "select count(*) from public.saved_results") === "1003", "upgrade: existing saved results are kept, even above the cap or dated ahead (the cap applies to new saves)");
    psql(OLD, read("tests/lib/consent-helper.sql") + "\nselect t_consent('d0000000-0000-0000-0000-000000000001');");   // past the consent trigger, so the cap answers
    const err = errOf(() => psql(OLD, `set role authenticated; select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000001', false); insert into public.saved_results (calculator, client_id) values ('tdee', gen_random_uuid());`));
    report(/saved_results_limit/.test(err), "upgrade: an account already above 1,000 can't add more");
    psql(OLD, read(LIMITS));
    report(q1(OLD, "select string_agg(coalesce(display_name, '<null>'), ',' order by user_id) from public.profiles") === names, "upgrade: applying the migration a second time succeeds and changes nothing");
  } catch (e) { report(false, "upgrade: " + String(e.stderr || e.message).slice(0, 600)); }

  // ===== verify_production.sql notices a production build WITHOUT the limits migration =====
  const NOLIM = fresh("nolimits");
  try {
    psql(NOLIM, shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => f !== LIMITS)) + "\ninsert into bm_private.environment values (true, 'production');");
    const bad = verify(NOLIM).filter((r) => r[1] === "f" && r[2] === "f").map((r) => r[0]).sort();
    report(JSON.stringify(bad) === JSON.stringify(["constraint profiles_display_name_chars validated", "saved_results_guard has search_path pinned", "trigger bm_20_saved_results_cap enabled on saved_results"]),
      "without the limits migration, exactly its three rows read ok = false: " + bad.join("; "));
  } catch (e) { report(false, "no-limits build: " + String(e.stderr || e.message).slice(0, 600)); }

  // ===== the staging build carries the same limits =====
  const STG = fresh("staging");
  try {
    psql(STG, shapes.staging());
    const v = verify(STG).filter((r) => ["trigger bm_20_saved_results_cap enabled on saved_results", "saved_results_guard has search_path pinned", "constraint profiles_display_name_chars validated"].includes(r[0]));
    report(v.length === 3 && v.every((r) => r[2] === "t"), "staging build (setup-all's parts): the cap trigger, its pinned function and the validated name constraint are there");
  } catch (e) { report(false, "staging build: " + String(e.stderr || e.message).slice(0, 600)); }
}

main().catch((e) => report(false, "error: " + (e.stack || e))).finally(() => {
  for (const d of created) { try { asPg(["dropdb", "--if-exists", d]); } catch (e) {} }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
});
