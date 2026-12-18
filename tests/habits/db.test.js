// Runs the Habits database tests on throwaway LOCAL Postgres databases (never a Supabase project), built only as the
// two shapes in tests/lib/schema-shapes.js: production (stub + supabase/migrations) and staging (stub +
// tests/lib/mark-staging.sql + the files from `node tools/build-staging-setup.mjs --list`). Upgrade-path cases (XP,
// XP rewards) cut the --list at the part they test, load their "before" data, then run that part twice.
//   node tests/habits/db.test.js         (needs psql and a local server; set PGDATABASE_ADMIN to override)
// Skips (exit 0 with a notice) when no local Postgres is available, unless CI, REQUIRE_PG or REQUIRE_DB is set: then a
// missing Postgres fails with "FAIL: Postgres required".
const { execFileSync } = require("child_process");
const path = require("path");
const shapes = require("../lib/schema-shapes.js");
const { root, read } = shapes;
const DB = "bm_habits_test_" + process.pid;
const asPg = (args, input) => {
  const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)];
  return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
};
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres (" + e.message.split("\n")[0] + ")"); process.exit(0); }
const fs = require("fs");
const FILES = shapes.stagingFiles();
const STAGING = shapes.staging();
// the staging shape up to (not including) the first --list part matching re, and that part
const before = (re) => shapes.stub() + shapes.markStaging() + shapes.join(FILES.slice(0, shapes.partIndex(re)));
const part = (re) => read(FILES[shapes.partIndex(re)]);
const XP = /_xp\.sql$/, XP_REWARDS = /_xp_rewards\.sql$/, PHOTOS = /photos_measurements\.sql$/;
// schema-only dump, for "nothing changed" (pg_dump 16.10+ adds a random \restrict key per run)
const dump = (db) => asPg(["pg_dump", "--schema-only", "--no-owner", db]).split("\n").filter((l) => !/^\\(un)?restrict /.test(l)).join("\n");
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
let out = "";
try {
  asPg(["createdb", DB]);
  // the staging shape, twice (every part must run again safely), then the Habits checks
  const sql = STAGING + shapes.join(FILES) + read("tests/habits/db.test.sql");
  out = asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DB], sql);
  // XP: an account with history before XP existed (xp.pre.sql), then the XP part twice (it must run safely again), then xp.test.sql
  const XDB = DB + "_xp";
  asPg(["createdb", XDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", XDB], before(XP) + read("tests/habits/xp.pre.sql") + part(XP) + part(XP) + read("tests/habits/xp.test.sql"));
  } finally { asPg(["dropdb", XDB]); }
  // the one-file setup (supabase/staging/setup-all.sql): up to date, marks and sets up a brand-new project, runs twice
  execFileSync(process.execPath, [path.join(root, "tools/build-staging-setup.mjs"), "--check"], { stdio: "pipe" });
  const SETUP = read("supabase/staging/setup-all.sql");
  const SDB = DB + "_all";
  asPg(["createdb", SDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB], shapes.stub() + SETUP + SETUP);
    const got = asPg(["psql", "-tAX", SDB, "-c", "select count(*) from habit_xp_policy where version = 2 and to_regclass('public.body_measurements') is not null and to_regclass('public.weight_log') is not null"]).trim();
    out += (got === "1" ? "t" : "f") + "|setup-all.sql: one file sets up a fresh test project, and runs again safely\n";
    const mark = asPg(["psql", "-tAX", SDB, "-c", "select (select count(*) from bm_private.environment) || ':' || (select name from bm_private.environment)"]).trim();
    out += (mark === "1:staging" ? "t" : "f") + "|setup-all.sql on a brand-new project: marks it, one row, 'staging' (" + mark + ")\n";
    const other = asPg(["psql", "-tAX", SDB, "-c", "select count(*) from pg_class where relname = 'bm_' || 'environment'"]).trim();
    let tracked = "";
    try { tracked = execFileSync("git", ["grep", "-n", "bm_" + "environment"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { if (e.status !== 1) tracked = "git grep failed: " + e.message; }
    out += (other === "0" && tracked === "" ? "t" : "f") + "|the only marker is bm_private.environment: no public.bm_" + "environment in the database or in any tracked file" + (tracked ? " " + tracked.split("\n")[0] : "") + "\n";
  } finally { asPg(["dropdb", SDB]); }
  // the guard. (1) an unmarked database that has profiles (today's production, from before the marker migration)
  const STAGED = [...(function walk(d) { return fs.readdirSync(path.join(root, d)).flatMap((f) => fs.statSync(path.join(root, d, f)).isDirectory() ? walk(d + "/" + f) : [d + "/" + f]); })("supabase/staging")]
    .filter((p) => p.endsWith(".sql") && p !== "supabase/staging/setup-all.sql").sort();
  const G1 = DB + "_g1";
  asPg(["createdb", G1]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G1], shapes.production() + "\ndrop schema bm_private cascade;");
    const d0 = dump(G1);
    const e = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G1], SETUP));
    out += (/UNMARKED/.test(e) && dump(G1) === d0 ? "t" : "f") + "|guard (1): setup-all.sql refuses an unmarked database that has profiles (UNMARKED), schema dump identical\n";
    const bad = STAGED.filter((p) => !/UNMARKED/.test(errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G1], read(p)))));
    out += (!bad.length && dump(G1) === d0 ? "t" : "f") + "|guard (1): every staging-only file (" + STAGED.length + ") refuses it too (UNMARKED), schema dump identical" + (bad.length ? " " + bad.join(", ") : "") + "\n";
  } finally { asPg(["dropdb", G1]); }
  // (2) a database marked 'production': setup-all.sql and every overlay file (and every other staging-only file) refuse
  const G2 = DB + "_g2";
  asPg(["createdb", G2]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], shapes.production() + "\ninsert into bm_private.environment values (true, 'production');");
    const d0 = dump(G2);
    const e = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], SETUP));
    out += (/STAGING ONLY/.test(e) && dump(G2) === d0 ? "t" : "f") + "|guard (2): setup-all.sql refuses a database marked production (STAGING ONLY), schema dump identical\n";
    for (const p of STAGED) {
      const e2 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], read(p)));
      out += (/STAGING ONLY/.test(e2) && dump(G2) === d0 ? "t" : "f") + "|guard (2): " + p.replace("supabase/staging/", "") + " refuses a database marked production (STAGING ONLY), schema dump identical\n";
    }
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], "delete from bm_private.environment;");
    const d1 = dump(G2);
    const e3 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], SETUP));
    out += (/STAGING ONLY/.test(e3) && dump(G2) === d1 ? "t" : "f") + "|guard: setup-all.sql refuses a marker table with no row (migrations ran, marker step forgotten), nothing changed\n";
    const badEmpty = STAGED.filter((p) => !/STAGING ONLY/.test(errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], read(p)))));
    out += (!badEmpty.length && dump(G2) === d1 ? "t" : "f") + "|guard: every staging-only file (" + STAGED.length + ") refuses a marker table with no row too (STAGING ONLY), nothing changed" + (badEmpty.length ? " " + badEmpty.join(", ") : "") + "\n";
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], "insert into bm_private.environment values (true, 'staging');");
    const d2 = dump(G2);
    const e4 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G2], SETUP));
    out += (/PRODUCTION/.test(e4) && dump(G2) === d2 ? "t" : "f") + "|guard, second check: setup-all.sql still refuses profiles without Habits tables, even when marked staging\n";
  } finally { asPg(["dropdb", G2]); }
  // (3) a brand-new database: setup-all.sql marks it 'staging' and applies, twice
  const G3 = DB + "_g3";
  asPg(["createdb", G3]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G3], shapes.stub() + SETUP);
    const once = asPg(["psql", "-tAX", G3, "-c", "select name from bm_private.environment"]).trim();
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G3], SETUP);
    const twice = asPg(["psql", "-tAX", G3, "-c", "select string_agg(name, ',') || '|' || (to_regclass('public.habits') is not null and to_regclass('public.member_invites') is not null) from bm_private.environment"]).trim();
    out += (once === "staging" && twice === "staging|true" ? "t" : "f") + "|guard (3): setup-all.sql marks a brand-new database 'staging' and applies, twice (" + once + ", " + twice + ")\n";
  } finally { asPg(["dropdb", G3]); }
  // account deletion with Habits data (tests/habits/delete.test.sql), on BOTH shapes: the production-only build and the
  // staging build; each in its own database so the fixtures meet nothing else
  for (const [tag, shape] of [["_dp", shapes.production()], ["_ds", STAGING]]) {
    const DDB = DB + tag;
    asPg(["createdb", DDB]);
    try {
      out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DDB], shape + read("tests/habits/delete.test.sql"));
    } finally { asPg(["dropdb", DDB]); }
  }
  // progress photos and measurement details, with a stand-in for Supabase Storage: the --list up to the photos part,
  // then that part twice (the members-only gate after it is tested in tests/members/db.test.js)
  const PDB = DB + "_ph";
  asPg(["createdb", PDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", PDB], before(PHOTOS) + part(PHOTOS) + part(PHOTOS) + read("tests/habits/photos.test.sql"));
  } finally { asPg(["dropdb", PDB]); }
  // XP rewards: the main site's account tables in the same project, accounts from before the rewards part, then it twice
  const RDB = DB + "_xr";
  asPg(["createdb", RDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", RDB], before(XP_REWARDS) + read("tests/habits/xp2.pre.sql") + part(XP_REWARDS) + part(XP_REWARDS) + read("tests/habits/xp2.test.sql"));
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
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db2], STAGING + `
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
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db3], STAGING + `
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
// notes (n|...) are printed, not counted
out.split("\n").filter((l) => /^n\|/.test(l)).forEach((l) => console.log("  note " + l.slice(2)));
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
