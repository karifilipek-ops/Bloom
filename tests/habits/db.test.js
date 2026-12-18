// Runs the Habits database tests on a throwaway LOCAL Postgres database (never a Supabase project):
// Supabase stand-ins + the staging migration (twice, to prove it can be re-run) + tests/habits/db.test.sql.
//   node tests/habits/db.test.js         (needs psql and a local server; set PGDATABASE_ADMIN to override)
// Skips (exit 0 with a notice) when no local Postgres is available, unless CI, REQUIRE_PG or REQUIRE_DB is set: then a
// missing Postgres fails with "FAIL: Postgres required".
const { execFileSync } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const DB = "bm_habits_test_" + process.pid;
const asPg = (args, input) => {
  const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)];
  return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
};
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres (" + e.message.split("\n")[0] + ")"); process.exit(0); }
const fs = require("fs");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
let out = "";
try {
  asPg(["createdb", DB]);
  const sql = read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") + read("supabase/staging/habits/001_habits.sql") +
    read("supabase/staging/habits/005_xp.sql") + read("supabase/staging/habits/006_xp_rewards.sql") + read("tests/habits/db.test.sql");
  out = asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DB], sql);
  // XP: an account with history before XP existed (xp.pre.sql), then 005 twice (it must run safely again), then xp.test.sql
  const XDB = DB + "_xp";
  asPg(["createdb", XDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", XDB], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") +
      read("tests/habits/xp.pre.sql") + read("supabase/staging/habits/005_xp.sql") + read("supabase/staging/habits/005_xp.sql") + read("tests/habits/xp.test.sql"));
  } finally { asPg(["dropdb", XDB]); }
  // the one-file setup (supabase/staging/setup-all.sql): up to date, runs twice on a fresh project, refuses production
  execFileSync(process.execPath, [path.join(root, "tools/build-staging-setup.mjs"), "--check"], { stdio: "pipe" });
  const SDB = DB + "_all";
  asPg(["createdb", SDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB], read("tests/habits/supabase-stub.sql") + read("supabase/staging/setup-all.sql") + read("supabase/staging/setup-all.sql"));
    const got = asPg(["psql", "-tAX", SDB, "-c", "select count(*) from habit_xp_policy where version = 2 and to_regclass('public.body_measurements') is not null and to_regclass('public.weight_log') is not null"]).trim();
    out += (got === "1" ? "t" : "f") + "|setup-all.sql: one file sets up a fresh test project, and runs again safely\n";
  } finally { asPg(["dropdb", SDB]); }
  const GDB = DB + "_guard";
  asPg(["createdb", GDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", GDB], read("tests/habits/supabase-stub.sql") + fs.readdirSync(path.join(root, "supabase/migrations")).sort().map((f) => read("supabase/migrations/" + f)).join("\n"));
    let refused = false;
    try { asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", GDB], read("supabase/staging/setup-all.sql")); } catch (e) { refused = /PRODUCTION/.test(String(e.stderr || e.message)); }
    const untouched = asPg(["psql", "-tAX", GDB, "-c", "select to_regclass('public.habits') is null"]).trim() === "t";
    out += (refused && untouched ? "t" : "f") + "|setup-all.sql: refuses a production-like database and changes nothing\n";
  } finally { asPg(["dropdb", GDB]); }
  // progress photos and measurement details (007), with a stand-in for Supabase Storage
  const PDB = DB + "_ph";
  asPg(["createdb", PDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", PDB], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") +
      fs.readdirSync(path.join(root, "supabase/migrations")).sort().map((f) => read("supabase/migrations/" + f)).join("\n") +
      read("supabase/staging/habits/005_xp.sql") + read("supabase/staging/habits/006_xp_rewards.sql") +
      read("supabase/staging/habits/007_photos_measurements.sql") + read("supabase/staging/habits/007_photos_measurements.sql") + read("tests/habits/photos.test.sql"));
  } finally { asPg(["dropdb", PDB]); }
  // XP rewards (006): the main site's account tables in the same project, accounts from before 006, then 006 twice
  const RDB = DB + "_xr";
  asPg(["createdb", RDB]);
  const MAIN = fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => read("supabase/migrations/" + f)).join("\n");
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", RDB], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") + MAIN +
      read("supabase/staging/habits/005_xp.sql") + read("tests/habits/xp2.pre.sql") + read("supabase/staging/habits/006_xp_rewards.sql") + read("supabase/staging/habits/006_xp_rewards.sql") + read("tests/habits/xp2.test.sql"));
  } finally { asPg(["dropdb", RDB]); }
} catch (e) {
  console.log(e.stdout || ""); console.log(e.stderr || e.message);
  try { asPg(["dropdb", DB]); } catch (_) {}
  process.exit(1);
}
asPg(["dropdb", DB]);
let pass = 0, fail = 0;
// Concurrency: 4 connections at once, each adding 1 twenty-five times with its own request ids, and all of
// them also replaying one shared request id. Expect exactly 4*25 + 1 = 101.
(function concurrent() {
  const db2 = DB + "_c";
  asPg(["createdb", db2]);
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db2], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") + `
    insert into auth.users values ('11111111-1111-1111-1111-111111111111', 't@example.test', now());
    select habit_enroll_tester('t@example.test');
    insert into habit_settings (user_id, time_zone) values ('11111111-1111-1111-1111-111111111111', 'UTC');
    insert into habits (id, user_id, name, kind, unit, quick_add, cadence, start_date) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'Walk', 'amount', 'min', 1, 'daily', current_date - 1);
    insert into habit_revisions values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', current_date - 1, 20, 127);`);
  const { spawn } = require("child_process");
  const script = (k) => "set role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);\n" +
    Array.from({ length: 25 }, (_, i) => `select habit_add_amount('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (now() at time zone 'UTC')::date, 1, '${(k + 1).toString(16).padStart(8, "0")}-0000-4000-8000-${i.toString(16).padStart(12, "0")}');\nselect habit_add_amount('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (now() at time zone 'UTC')::date, 1, 'ffffffff-0000-4000-8000-000000000000');`).join("\n");
  const runs = [0, 1, 2, 3].map((k) => new Promise((res) => {
    const root0 = process.getuid && process.getuid() === 0;
    const p = root0 ? spawn("su", ["postgres", "-c", "psql -q -X -v ON_ERROR_STOP=1 " + db2]) : spawn("psql", ["-q", "-X", "-v", "ON_ERROR_STOP=1", db2]);
    let err = ""; p.stderr.on("data", (d) => (err += d)); p.stdout.on("data", () => {});
    p.on("close", (code) => res({ code, err }));
    p.stdin.end(script(k));
  }));
  global.__concurrent = Promise.all(runs).then((rs) => {
    const v = +asPg(["psql", "-tAX", db2, "-c", "select value from habit_entries"]).trim();
    asPg(["dropdb", db2]);
    return { v, errors: rs.filter((r) => r.code).map((r) => r.err.split("\n")[0]) };
  });
})();
(function concurrentXp() {
  const db3 = DB + "_cx";
  asPg(["createdb", db3]);
  const U = "11111111-1111-1111-1111-111111111111";
  const hid = (k) => `e000000${k}-0000-0000-0000-000000000000`;
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db3], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql") + read("supabase/staging/habits/005_xp.sql") + `
    insert into auth.users values ('${U}', 't@example.test', now());
    select habit_enroll_tester('t@example.test');
    insert into habit_settings (user_id, time_zone) values ('${U}', 'UTC');
    insert into habits (id, user_id, name, kind, cadence, start_date) select ('e000000' || n || '-0000-0000-0000-000000000000')::uuid, '${U}', 'H' || n, 'binary', 'daily', current_date - 5 from generate_series(1, 5) n;
    insert into habit_revisions select id, user_id, start_date, 1, 127 from habits;`);
  const { spawn } = require("child_process");
  const day = "(now() at time zone 'UTC')::date";
  const script = (k) => `set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);\n` +
    Array.from({ length: 15 }, () => `select habit_set_done('${hid(k)}', ${day}, true); select habit_set_done('${hid(k)}', ${day}, false);`).join("\n") +
    `\nselect habit_set_done('${hid(k)}', ${day}, true);\n`;
  const runs = [1, 2, 3, 4, 5].map((k) => new Promise((res) => {
    const root0 = process.getuid && process.getuid() === 0;
    const p = root0 ? spawn("su", ["postgres", "-c", "psql -q -X -v ON_ERROR_STOP=1 " + db3]) : spawn("psql", ["-q", "-X", "-v", "ON_ERROR_STOP=1", db3]);
    let err = ""; p.stderr.on("data", (d) => (err += d)); p.stdout.on("data", () => {});
    p.on("close", (code) => res({ code, err }));
    p.stdin.end(script(k));
  }));
  global.__concurrentXp = Promise.all(runs).then((rs) => {
    const r = asPg(["psql", "-tAX", db3, "-c", `select count(*) || '|' || coalesce(sum(xp), 0) from habit_xp_awards`]).trim();
    asPg(["dropdb", db3]);
    return { r, errors: rs.filter((x) => x.code).map((x) => x.err.split("\n")[0]) };
  });
})();
out.split("\n").filter((l) => /^[tf]\|/.test(l)).forEach((l) => {
  const ok = l[0] === "t", msg = l.slice(2);
  if (ok) pass++; else fail++;
  console.log((ok ? "  ok   " : "  FAIL ") + msg);
});
global.__concurrent.then(({ v, errors }) => {
  const ok = v === 101 && !errors.length;
  if (ok) pass++; else fail++;
  console.log((ok ? "  ok   " : "  FAIL ") + `concurrent quick adds from 4 connections: ${v} (expected 101)` + (errors.length ? " " + errors.join("; ") : ""));
  return global.__concurrentXp;
}).then(({ r, errors }) => {
  const ok = r === "3|105" && !errors.length;
  if (ok) pass++; else fail++;
  console.log((ok ? "  ok   " : "  FAIL ") + `concurrent check-ins of 5 habits from 5 connections: ${r} rewards|XP (expected 3|105)` + (errors.length ? " " + errors.join("; ") : ""));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
});
