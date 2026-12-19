// Runs the Habits database tests on throwaway LOCAL Postgres databases (never a Supabase project), built only as the
// two shapes in tests/lib/schema-shapes.js: production (stub + supabase/migrations) and staging (stub +
// tests/lib/mark-staging.sql + the files from `node tools/build-staging-setup.mjs --list`). Upgrade-path cases (XP,
// XP rewards) cut the --list at the part they test, load their "before" data, then run that part twice.
//   node tests/habits/db.test.js         (needs psql and a local server; set PGDATABASE_ADMIN to override)
// Skips (exit 0 with a notice) when no local Postgres is available, unless CI, REQUIRE_PG or REQUIRE_DB is set: then a
// missing Postgres fails with "FAIL: Postgres required".
const { execFileSync, spawnSync } = require("child_process");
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
// t_consent(uid): health-data consent for test users (tests/lib/consent-helper.sql), loaded in front of each test file
const CONSENT = read("tests/lib/consent-helper.sql");
const XP = /_xp\.sql$/, XP_REWARDS = /_xp_rewards\.sql$/;
const PHOTO_MIGRATION = "supabase/migrations/20261220000400_progress_photos_measurements.sql";
// the lines only in a, and only in b (for a failing schema comparison)
const diffLines = (a, b) => { const A = new Set(a.split("\n")), B = new Set(b.split("\n")); return { only_first: [...A].filter((x) => !B.has(x)).slice(0, 8), only_second: [...B].filter((x) => !A.has(x)).slice(0, 8) }; };
// schema-only dump, for "nothing changed" (pg_dump 16.10+ adds a random \restrict key per run)
const dump = (db) => asPg(["pg_dump", "--schema-only", "--no-owner", db]).split("\n").filter((l) => !/^\\(un)?restrict /.test(l)).join("\n");
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message); } };
let out = "";

// ================= Habits migrations (20261220000500 to 0900) on both builds =================
// The functions a signed-in page may call: the ONE expected list for both builds. It must equal the client list in the
// closing grants block (between "-- BEGIN client_functions" and "-- END client_functions") of the last Habits file.
const CLIENT_FUNCTIONS = [
  "public.habit_status()", "public.habit_am_i_tester()", "public.habit_access_ok()", "public.habit_me()",
  "public.habit_save_settings(text, boolean, boolean)", "public.habit_create(jsonb)", "public.habit_update(uuid, jsonb, integer)",
  "public.habit_archive(uuid)", "public.habit_delete(uuid)", "public.habit_unarchive(uuid)", "public.habit_lifetime_stats(date)",
  "public.habit_set_done(uuid, date, boolean, integer)", "public.habit_add_amount(uuid, date, integer, uuid)",
  "public.habit_set_amount(uuid, date, integer, integer)", "public.habit_set_skip(uuid, date, boolean)",
  "public.habit_set_week_pause(uuid, date, boolean)", "public.habit_device_status(uuid, text)", "public.habit_valid_tz(text)",
  "public.habit_xp_state()", "public.habit_set_xp_goal(uuid)"];
const ANON_FUNCTIONS = ["public.habit_status()"];
// never callable by anon or authenticated (whatever the list above says)
const NEVER_CLIENT = ["public.habit_access_ok_id(uuid)", "public.is_member_id(uuid)", "public.habit_rate(uuid, text, integer, interval)",
  "public.habit_ops_status()", "public.habit_xp_sync(uuid, date)", "public.habit_enroll_tester(text, text)", "public.habit_remove_tester(text)",
  "public.habit_device_register(uuid, uuid, text, text, text, text)", "public.habit_dispatch_claim(timestamp with time zone, integer, integer)",
  "public.habit_cleanup()", "public.habit_log_max_for(uuid)", "public.habit_check_log_date(habits, date, date, date)",
  "public.habit_lifetime_stats_for(uuid, date, date)", "public.habit_template_group(text)", "public.habit_template_groups()",
  "public.habit_test_claim(uuid, uuid)"];
const sqlArr = (a) => "array[" + a.map((f) => `'${f}'`).join(", ") + "]::text[]";
const grantsSql = () => `
create function t_callable(r text) returns text[] language sql as $$
  select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like 'habit\\_%' or p.proname = 'is_member_id') and has_function_privilege(r, p.oid, 'execute') $$;
create function t_norm(a text[]) returns text[] language sql as $$
  select coalesce(array_agg(coalesce(to_regprocedure(x)::text, 'MISSING ' || x) order by coalesce(to_regprocedure(x)::text, 'MISSING ' || x)), '{}') from unnest(a) x $$;
select t_ok(t_callable('anon') = t_norm(${sqlArr(ANON_FUNCTIONS)}), 'grants: anon can call exactly habit_status() (got ' || array_to_string(t_callable('anon'), ', ') || ')');
select t_ok(t_callable('authenticated') = t_norm(${sqlArr(CLIENT_FUNCTIONS)}), 'grants: authenticated can call exactly the client list (got ' || array_to_string(t_callable('authenticated'), ', ') || ')');
select t_ok(not exists (select 1 from unnest(t_norm(${sqlArr(NEVER_CLIENT)})) f where f like 'MISSING %' or has_function_privilege('authenticated', f::regprocedure, 'execute') or has_function_privilege('anon', f::regprocedure, 'execute')),
  'grants: habit_access_ok_id, is_member_id, habit_rate, habit_ops_status, habit_xp_sync and the sender/admin functions are not client-callable');
select t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'habit\\_%' or p.proname = 'is_member_id')
  and has_function_privilege('public', p.oid, 'execute')), 'grants: no habit_ function (nor is_member_id) is executable by PUBLIC');
select t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'habit\\_%' or p.proname = 'is_member_id')
  and not has_function_privilege('service_role', p.oid, 'execute')), 'grants: service_role can call every habit_ function and is_member_id');
`;
const UID = { T: "b1111111-1111-1111-1111-111111111111", M: "b2222222-2222-2222-2222-222222222222", O: "b3333333-3333-3333-3333-333333333333" };
const WHO = { T: "the tester", M: "a member", O: "an account neither tester nor invited" };
// each account's own push installation (made directly in the matrix set-up), e.g. f1111111-... for T
const INST = Object.fromEntries(Object.entries(UID).map(([k, u]) => [k, "f" + u.slice(1)]));
// who may use Habits: 'members' is every account on production, the invite allowlist (plus testers) on staging
const allowed = (build, mode, who) => mode === "everyone" || (mode === "testers" && who === "T") || (mode === "members" && (build === "production" || who !== "O"));
// Every client function, and what the matrix calls for it. Outside the mode each one raises 'habits unavailable',
// except the few that only answer questions about access (they return the no-access answer and nothing else):
// habit_status (the mode, for anyone), habit_access_ok / habit_am_i_tester (false), habit_me (access false) and
// habit_valid_tz (a pure time zone check that reads no data).
const CLIENT_CALLS = {
  "public.habit_status()": { call: "habit_status()", answers: (ok, mode) => `habit_status() = '{"mode":"${mode}"}'::jsonb` },
  "public.habit_access_ok()": { call: "habit_access_ok()", answers: (ok) => `habit_access_ok() = ${ok}` },
  "public.habit_am_i_tester()": { call: "habit_am_i_tester()", answers: (ok) => `habit_am_i_tester() = ${ok}` },
  "public.habit_me()": { call: "habit_me()", answers: (ok, mode) => `(habit_me()->>'access')::boolean = ${ok} and habit_me()->>'mode' = '${mode}'` },
  "public.habit_valid_tz(text)": { call: "habit_valid_tz('UTC')", answers: () => `habit_valid_tz('UTC') and not habit_valid_tz('+05:00')` },
  "public.habit_save_settings(text, boolean, boolean)": { call: "habit_save_settings('UTC')" },
  "public.habit_create(jsonb)": { call: `habit_create('{"name":"x","kind":"binary","cadence":"daily"}')` },
  "public.habit_update(uuid, jsonb, integer)": { call: `habit_update(gen_random_uuid(), '{"name":"y"}'::jsonb, null)` },
  "public.habit_archive(uuid)": { call: "habit_archive(gen_random_uuid())" },
  "public.habit_delete(uuid)": { call: "habit_delete(gen_random_uuid())" },
  "public.habit_unarchive(uuid)": { call: "habit_unarchive(gen_random_uuid())" },
  "public.habit_lifetime_stats(date)": { call: "habit_lifetime_stats(date '2026-12-14')" },
  "public.habit_set_done(uuid, date, boolean, integer)": { call: "habit_set_done(gen_random_uuid(), current_date, true, null)" },
  "public.habit_add_amount(uuid, date, integer, uuid)": { call: "habit_add_amount(gen_random_uuid(), current_date, 1, gen_random_uuid())" },
  "public.habit_set_amount(uuid, date, integer, integer)": { call: "habit_set_amount(gen_random_uuid(), current_date, 1, null)" },
  "public.habit_set_skip(uuid, date, boolean)": { call: "habit_set_skip(gen_random_uuid(), current_date, true)" },
  "public.habit_set_week_pause(uuid, date, boolean)": { call: "habit_set_week_pause(gen_random_uuid(), current_date, true)" },
  "public.habit_device_status(uuid, text)": { call: "habit_device_status(gen_random_uuid(), null)" },
  "public.habit_xp_state()": { call: "habit_xp_state()" },
  "public.habit_set_xp_goal(uuid)": { call: "habit_set_xp_goal(gen_random_uuid())" },
};
// the service functions that must use habit_access_ok_id, and that the matrix calls for every mode and account
const SERVICE_CALLED = ["public.habit_access_ok_id(uuid)", "public.habit_device_register(uuid, uuid, text, text, text, text)",
  "public.habit_dispatch_claim(timestamp with time zone, integer, integer)", "public.habit_test_claim(uuid, uuid)",
  "public.habit_reminder_block(uuid, date, uuid)"];
const MATRIX_CALLED = [...Object.keys(CLIENT_CALLS), ...SERVICE_CALLED];
// set-up for the matrix: push on (habit_config.push_enabled; production starts with it off), each account's Walk habit
// reminds at 11:55 UTC and each account has one enabled device; the scheduler runs as if it were 12:00 UTC today (t_now)
const matrixSetup = () => `reset role;
update habit_config set push_enabled = true;
update habits set reminder_enabled = true, reminder_time = '11:55' where name = 'Walk' and user_id in (${Object.values(UID).map((u) => `'${u}'`).join(", ")});
insert into habit_devices (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret) values
${Object.keys(UID).map((k) => `  ('${UID[k]}', '${INST[k]}', 'https://web.push.apple.com/matrix-${k}', md5('matrix-${k}'), 'p', 'a')`).join(",\n")};
create table t_now as select (((now() at time zone 'UTC')::date + time '12:00') at time zone 'UTC') as at;
grant select on t_now to authenticated, anon, service_role;
`;
const matrixSql = (build) => matrixSetup() + ["off", "testers", "members", "everyone"].map((mode) => `reset role;\nupdate habit_config set mode = '${mode}';\n` +
  // the scheduler, once per mode, on an empty outbox: which accounts' due reminders does it queue?
  `delete from habit_dispatch;\nset role service_role;\nselect count(*) from habit_dispatch_claim((select at from t_now));\nreset role;\n` +
  Object.keys(UID).map((who) => {
    const ok = allowed(build, mode, who), u = UID[who], tag = `mode ${mode}, ${WHO[who]}`;
    return `set role authenticated;\nselect as_user('${u}');\n` +
      `select t_ok(habit_access_ok() = ${ok}, '${tag}: client habit_access_ok() is ${ok}');\n` +
      `select t_ok((habit_me()->>'access')::boolean = ${ok} and (habit_me()->>'tester')::boolean = ${ok} and habit_me()->>'mode' = '${mode}', '${tag}: client habit_me() says access ${ok}, mode ${mode}');\n` +
      `select t_ok(((select count(*) from habits) > 0) = ${ok} and (select count(*) from habit_settings) = ${ok ? 1 : 0}, '${tag}: client sees ${ok ? "its own rows" : "no rows (RLS)"}');\n` +
      (ok ? `select t_ok(habit_save_settings('UTC') is not null and habit_create('{"name":"x","kind":"binary","cadence":"daily"}') is not null, '${tag}: client RPCs work');\n`
          : Object.entries(CLIENT_CALLS).map(([f, c]) => c.answers
            ? `select t_ok(${c.answers(false, mode)}, '${tag}: client ${f.replace("public.", "")} gives only the no-access answer');\n`
            : `select t_err($q$ select ${c.call} $q$, '${tag}: client ${f.replace("public.", "")} raises habits unavailable', '^habits unavailable$');\n`).join("")) +
      `reset role;\nset role service_role;\n` +
      `select t_ok(habit_access_ok_id('${u}') = ${ok}, '${tag}: service habit_access_ok_id is ${ok}');\n` +
      `select t_ok(exists (select 1 from habit_dispatch where user_id = '${u}' and kind = 'reminder') = ${ok}, '${tag}: service habit_dispatch_claim ${ok ? "queues" : "does not queue"} the due reminder');\n` +
      `select t_ok(habit_reminder_block((select id from habits where user_id = '${u}' and name = 'Walk'), (select (at at time zone 'UTC')::date from t_now), (select id from habit_devices where installation_id = '${INST[who]}')) ${ok ? "is null" : "= 'not_tester'"}, '${tag}: service habit_reminder_block says ${ok ? "send (null)" : "not_tester"}');\n` +
      (ok ? `select t_ok((select count(*) from habit_test_claim('${u}', '${INST[who]}')) = 1, '${tag}: service habit_test_claim queues a test notification');\n`
          : `select t_err($q$ select * from habit_test_claim('${u}', '${INST[who]}') $q$, '${tag}: service habit_test_claim raises habits unavailable', '^habits unavailable$');\n`) +
      (ok ? `select t_ok(habit_device_register('${u}', gen_random_uuid(), 'https://web.push.apple.com/${mode}-${who}', 'p', 'a') ? 'device_id', '${tag}: service may register a device');\n`
          : `select t_err($q$ select habit_device_register('${u}', gen_random_uuid(), 'https://web.push.apple.com/${mode}-${who}', 'p', 'a') $q$, '${tag}: service refuses to register a device (habits unavailable)', '^habits unavailable$');\n`) +
      `reset role;\n`;
  }).join("") +
  (mode === "members" ? (build === "production"
    ? `select t_ok(exists (select 1 from habit_dispatch where user_id = '${UID.O}' and kind = 'reminder'), 'mode members on production: an account that is not invited still gets its reminder');\n`
    : `select t_ok(not exists (select 1 from habit_dispatch where user_id = '${UID.O}' and kind = 'reminder') and exists (select 1 from habit_dispatch where user_id = '${UID.M}' and kind = 'reminder'), 'mode members on staging: the invited member gets its reminder, the account that is not invited does not');\n`) : "")
).join("") +
  "reset role;\nupdate habit_config set mode = 'testers';\n";
// coverage (after grantsSql, which defines t_norm): every Habits function a client role can execute is called by the matrix
const coverageSql = () => `reset role;\nselect t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'habit\\_%' or p.proname = 'is_member_id')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  and not (p.oid::regprocedure::text = any (t_norm(${sqlArr(MATRIX_CALLED)})))),
  'coverage: every Habits function anon or authenticated can execute is called by the mode matrix (not covered: ' || coalesce((select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'habit\\_%' or p.proname = 'is_member_id')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) and not (p.oid::regprocedure::text = any (t_norm(${sqlArr(MATRIX_CALLED)})))), 'none') || ')');\n`;
const psqlT = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const sorted = (s) => s.split("\n").sort().join("\n");
const one = (db, q) => asPg(["psql", "-tAX", db, "-c", q]).trim();
const LEFTOVER = `select (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and (c.relname like 'habit\\_%' or c.relname = 'habits'))
  + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'habit\\_%')
  + (select count(*) from pg_trigger where not tgisinternal and tgname in ('weight_log_xp', 'profiles_xp', 'saved_results_xp', 'body_measurements_xp'))
  + (select count(*) from pg_policies where coalesce(qual, '') || coalesce(with_check, '') like '%habit%')`;
const COUNTS = "select (select count(*) from weight_log) || ':' || (select count(*) from profiles) || ':' || (select count(*) from saved_results)";
const SEED = `update habit_config set mode = 'everyone';
insert into auth.users (id, email, email_confirmed_at) values ('c1111111-1111-1111-1111-111111111111', 'r1@rollback.test', now()), ('c2222222-2222-2222-2222-222222222222', 'r2@rollback.test', now());
select habit_enroll_tester('r1@rollback.test');
insert into profiles (user_id, display_name) select id, 'R' from auth.users where email like '%@rollback.test';
insert into saved_results (user_id, calculator, client_id) select id, 'tdee', gen_random_uuid() from auth.users where email like '%@rollback.test';
insert into weight_log (user_id, logged_on, weight, unit) select u.id, current_date - g, 180, 'lb' from auth.users u, generate_series(0, 4) g where u.email like '%@rollback.test';
insert into habit_settings (user_id, time_zone) select id, 'UTC' from auth.users where email like '%@rollback.test';
insert into habits (id, user_id, name, kind, cadence, start_date) select gen_random_uuid(), id, 'Walk', 'binary', 'daily', current_date - 3 from auth.users where email like '%@rollback.test';
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits;
insert into habit_entries (habit_id, user_id, local_date, value) select id, user_id, current_date, 1 from habits;
select habit_rate('c1111111-1111-1111-1111-111111111111', 'test', 5, interval '1 minute');
`;
function habitsAccessCases() {
  let o = "";
  const MIG = shapes.join(shapes.migrationFiles());
  // the client list in the closing grants block is the same list this test expects
  const block = (read("supabase/migrations/20261220000900_habits_ops.sql").match(/-- BEGIN client_functions([\s\S]*?)-- END client_functions/) || [, ""])[1];
  const fromBlock = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/\s+/g, "")).sort().join(",");
  const callKeys = Object.entries(CLIENT_CALLS).filter(([f, c]) => c.call.startsWith(f.replace(/^public\./, "").replace(/\(.*$/, "") + "(")).map(([f]) => f).sort().join(","),
    clientKeys = [...CLIENT_FUNCTIONS].sort().join(",");
  o += (callKeys === clientKeys ? "t" : "f") + "|coverage: the mode matrix has a call for every client function, each raising habits unavailable outside the mode unless it only answers about access" + (callKeys === clientKeys ? "" : " (" + callKeys + " vs " + clientKeys + ")") + "\n";
  o += (fromBlock === CLIENT_FUNCTIONS.map((f) => f.replace(/\s+/g, "")).sort().join(",") ? "t" : "f") + "|grants: the closing grants block's client list equals the test's expected list\n";
  // every Habits file after 20261220000900 ends with a word-for-word copy of its closing grants block
  {
    const closing = (f) => { const s = read(f), i = s.indexOf("-- Closing grants"); return i < 0 ? null : s.slice(s.lastIndexOf("\n-- ====", i)).trimEnd(); };
    const want = closing("supabase/migrations/20261220000900_habits_ops.sql");
    const later = shapes.migrationFiles().filter((f) => /_habits(_[a-z_]+)?\.sql$/.test(f) && f > "supabase/migrations/20261220000900_habits_ops.sql");
    const bad = later.filter((f) => closing(f) !== want || !read(f).trimEnd().endsWith(want));
    o += (want && later.length >= 1 && !bad.length ? "t" : "f") + "|grants: every later Habits file (" + later.map((f) => f.replace(/^.*\//, "")).join(", ") + ") ends with the closing grants block of 20261220000900" + (bad.length ? " (differs: " + bad.join(", ") + ")" : "") + "\n";
  }
  // (1) twice on a fresh unmarked stub, on one marked production and on one marked staging: the second run changes nothing
  const twice = [
    ["unmarked", shapes.production(), MIG],
    ["marked production", shapes.production() + "\ninsert into bm_private.environment values (true, 'production');\n" + MIG, MIG],
    ["marked staging", shapes.stub() + shapes.markStaging() + MIG, MIG]];
  twice.forEach(([label, first, again], i) => {
    const T2 = DB + "_tw" + i;
    asPg(["createdb", T2]);
    try {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", T2], first);
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", T2], "update habit_config set mode = 'everyone', push_enabled = true;");
      const d1 = sorted(dump(T2));
      const e = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", T2], again));
      const d2 = sorted(dump(T2));
      const row = one(T2, "select count(*) || ':' || min(mode) || ':' || bool_and(push_enabled) from habit_config");
      o += (!e && d1 === d2 ? "t" : "f") + `|migrations twice (${label}): the second run succeeds and the schema dump is identical${e ? " " + e.split("\n")[0] : ""}\n`;
      o += (row === "1:everyone:true" ? "t" : "f") + `|migrations twice (${label}): habit_config keeps one row and a mode set by hand (${row})\n`;
    } finally { asPg(["dropdb", T2]); }
  });
  // (2) the access matrix, grants and fixed checks, on the production build and on the staging build
  // one pass of the migrations each (a second pass would re-close and re-grant, hiding a missing closing block)
  [["production", shapes.production()], ["staging", STAGING]].forEach(([build, schema]) => {
    const A = DB + "_ac_" + build;
    asPg(["createdb", A]);
    try {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", A], schema);
      o += psqlT(A, CONSENT + read("tests/habits/access.test.sql").replace(/:'build'/g, `'${build}'`) + matrixSql(build) + grantsSql() + coverageSql() +
        "select case when ok then 't' else 'f' end || '|' || msg from t_results order by n;");
    } finally { asPg(["dropdb", A]); }
  });
  // (3) rollback: every Habits object goes, weight_log/profiles/saved_results rows stay, is_member_id stays; runs twice;
  // the migrations install Habits again afterwards. On both builds.
  [["production", shapes.production(), MIG], ["staging", STAGING, shapes.join(FILES)]].forEach(([build, schema, reinstall]) => {
    const R = DB + "_rb_" + build;
    asPg(["createdb", R]);
    try {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", R], schema + SEED);
      const before = one(R, COUNTS), habitsBefore = one(R, "select count(*) from habit_xp_rewards");
      const e1 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", R], read("supabase/rollback/habits_down.sql")));
      const left = one(R, LEFTOVER), after = one(R, COUNTS);
      const member = one(R, "select to_regprocedure('public.is_member_id(uuid)') is not null and to_regprocedure('public.is_member()') is not null");
      o += (!e1 && left === "0" ? "t" : "f") + `|[${build}] rollback removes every habit_ table, view, function (habit_status too), XP trigger and habit policy (${left} left)${e1 ? " " + e1.split("\n")[0] : ""}\n`;
      o += (before === after && before === "10:2:2" && +habitsBefore > 0 ? "t" : "f") + `|[${build}] rollback keeps weight_log/profiles/saved_results rows unchanged (${before} -> ${after})\n`;
      o += (member === "t" ? "t" : "f") + `|[${build}] rollback keeps is_member_id and is_member (they belong to 20261220000300_members.sql)\n`;
      const d1 = dump(R);
      const e2 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", R], read("supabase/rollback/habits_down.sql")));
      o += (!e2 && dump(R) === d1 ? "t" : "f") + `|[${build}] rollback runs again safely with nothing to undo${e2 ? " " + e2.split("\n")[0] : ""}\n`;
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", R], "insert into weight_log (user_id, logged_on, weight, unit) values ('c1111111-1111-1111-1111-111111111111', current_date - 9, 181, 'lb');");
      const e3 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", R], reinstall));
      const back = one(R, "select (select count(*) from habit_config) || ':' || (select count(*) from habits) || ':' || (to_regprocedure('public.habit_status()') is not null)");
      const expectBack = "1:0:true";
      o += (!e3 && back === expectBack ? "t" : "f") + `|[${build}] after a rollback the migrations install Habits again, empty (${back})${e3 ? " " + e3.split("\n")[0] : ""}\n`;
    } finally { asPg(["dropdb", R]); }
  });
  return o;
}

// ================= ops: habit_ops_status, habit_cleanup and the per-account limits (production build) =================
// tests/habits/ops.test.sql on the production build marked 'production'; its "-- @cron-stub" line becomes
// tests/lib/cron-stub.sql, so the first checks run without a cron schema.
function opsCases() {
  const O = DB + "_ops";
  asPg(["createdb", O]);
  try {
    const sql = shapes.production() + "\ninsert into bm_private.environment values (true, 'production');\n" +
      CONSENT + read("tests/habits/ops.test.sql").replace(/^-- @cron-stub$/m, () => read("tests/lib/cron-stub.sql")) +
      "\nselect case when ok then 't' else 'f' end || '|' || msg from t_results order by n;";
    return psqlT(O, sql);
  } finally { asPg(["dropdb", O]); }
}

// ================= rules (production build): delete, undo archive, the 100-habit total, the time zone cooldown and
// ceiling, push off, the lifetime-stats Monday rule (tests/habits/rules.test.sql) =================
function rulesCases() {
  const D = DB + "_rules";
  asPg(["createdb", D]);
  try {
    return psqlT(D, shapes.production() + CONSENT + read("tests/habits/rules.test.sql")).split("\n").filter((l) => /^[tf]\|/.test(l)).join("\n") + "\n";
  } finally { asPg(["dropdb", D]); }
}

// ================= lifetime stats (production build): the SQL template -> group map, and the database's part before
// a Monday plus logic.js over the window equals logic.js over the whole history =================
function lifetimeCases() {
  let o = "";
  const L = require("../../assets/js/habits/logic.js");
  const F = require("./fixtures/lifetime-fixture.js").build();
  const FIX = JSON.parse(read("tests/habits/fixtures/template-groups.json"));
  const canon = (m) => JSON.stringify(Object.keys(m).sort().map((k) => [k, m[k]]));
  const D = DB + "_life";
  asPg(["createdb", D]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", D], shapes.production());
    // (1) the group map: every template in the fixture (which logic.test.js keeps equal to logic.js TEMPLATES)
    const sqlMap = JSON.parse(one(D, "select coalesce(jsonb_object_agg(template, grp), '{}') from habit_template_groups()"));
    const sqlCount = +one(D, "select count(*) from habit_template_groups()");
    const wrong = Object.keys(FIX).filter((k) => one(D, `select coalesce(habit_template_group('${k}'), 'NULL')`) !== FIX[k]);
    o += (!wrong.length && sqlCount === Object.keys(FIX).length && canon(sqlMap) === canon(FIX) ? "t" : "f") +
      `|lifetime: habit_template_group gives the group in tests/habits/fixtures/template-groups.json for every one of its ${Object.keys(FIX).length} templates, and the SQL map has the same count (${sqlCount})` + (wrong.length ? " (wrong: " + wrong.join(", ") + ")" : "") + "\n";
    o += (canon(sqlMap) === canon(L.templateGroups()) ? "t" : "f") + "|lifetime: the SQL template -> group map equals logic.js TEMPLATES (templateGroups)\n";
    o += (one(D, "select habit_template_group('retired_template') is null and habit_template_group('') is null and habit_template_group(null) is null") === "t" ? "t" : "f") +
      "|lifetime: an unknown, empty or missing template has no group in SQL (null)\n";
    // (2) the mixed 600-day fixture, written directly (XP triggers off: they play no part here)
    const U = "f1000000-0000-0000-0000-0000000000ff";
    const q = (v) => v == null ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
    const rows = (list, cols) => list.map((r) => "(" + cols.map((c) => c === "user_id" ? q(U) : q(r[c])).join(", ") + ")").join(",\n");
    const HC = ["id", "user_id", "name", "template", "kind", "unit", "quick_add", "cadence", "start_date", "archived_on", "reminder_days", "sort_order"];
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", D], `set session_replication_role = replica;
insert into auth.users (id, email, email_confirmed_at) values ('${U}', 'lifetime@example.test', now());
insert into habits (${HC.join(", ")}) values\n${rows(F.habits, HC)};
update habits set archived_at = archived_on::timestamptz where archived_on is not null;
insert into habit_revisions (habit_id, user_id, effective_from, target, days) values\n${rows(F.revisions, ["habit_id", "user_id", "effective_from", "target", "days"])};
insert into habit_entries (habit_id, user_id, local_date, value, skipped) values\n${rows(F.entries, ["habit_id", "user_id", "local_date", "value", "skipped"])};
insert into habit_week_pauses (habit_id, user_id, week_start) values\n${rows(F.pauses, ["habit_id", "user_id", "week_start"])};
`);
    const full = L.lifetimeStats(F.habits, F.revisions, F.entries, F.pauses, null, F.today);
    const earliest = L.addDays(L.weekStart(F.habits.map((h) => h.start_date).sort()[0]), -7);
    const rpcAt = (pb) => JSON.parse(one(D, `select habit_lifetime_stats_for('${U}', '${pb}', '${F.today}')`));
    for (const [label, pb] of [["the window start", F.histFrom], ["a week before it", L.addDays(F.histFrom, -7)], ["a Monday before every start date", earliest],
      ["this week's Monday (the window alone has no met week)", L.weekStart(F.today)]]) {
      const rpc = rpcAt(pb), win = L.lifetimeStats(F.habits, F.revisions, F.entries, F.pauses, pb, F.today), got = L.combineLifetime(rpc, win);
      o += (JSON.stringify(got) === JSON.stringify(full) && rpc.before === pb ? "t" : "f") +
        `|lifetime parity, p_before = ${label} (${pb}): SQL habit_lifetime_stats before it + logic.js over [p_before, today] equals logic.js over the whole history (${JSON.stringify(got)} vs ${JSON.stringify(full)})\n`;
    }
    const before = rpcAt(F.histFrom), win = L.lifetimeStats(F.habits, F.revisions, F.entries, F.pauses, F.histFrom, F.today), none = rpcAt(earliest);
    o += (before.checks > 0 && win.checks > 0 && before.perfect_days > 0 && win.perfect > 0 && before.rounded_week && win.rounded && before.week_met && win.weekMet ? "t" : "f") +
      `|lifetime fixture: check-ins, a perfect day, a rounded week and a met weekly goal on each side of the window start (${JSON.stringify(before)} | ${JSON.stringify(win)})\n`;
    o += (none.checks === 0 && none.perfect_days === 0 && !none.week_met && !none.rounded_week ? "t" : "f") + "|lifetime: before every start date the SQL part is empty\n";
    const cur = L.lifetimeStats(F.habits, F.revisions, F.entries, F.pauses, L.weekStart(F.today), F.today);
    o += (!cur.weekMet ? "t" : "f") + "|lifetime fixture: a window of only this week has no met weekly goal, so that parity case needs the SQL part's week_met\n";
    o += (F.entries.some((e) => e.local_date === F.histFrom && F.habits.find((h) => h.id === e.habit_id).cadence === "weekly" && e.value >= 1) ? "t" : "f") +
      "|lifetime fixture: a weekly goal has a session in the week that starts exactly on the window start\n";
  } finally { asPg(["dropdb", D]); }
  return o;
}

// ================= supabase/ops/ops_cron_enable.sql and ops_cron_disable.sql (with tests/lib/cron-stub.sql) =================
// psql with stdout, stderr (NOTICEs) and exit status, whatever happens
const pgRun = (db, sql) => {
  const { spawnSync } = require("child_process");
  const args = ["psql", "-q", "-X", "-tA", "-v", "ON_ERROR_STOP=1", db];
  const r = process.getuid && process.getuid() === 0 ? spawnSync("su", ["postgres", "-c", args.map((a) => `'${a}'`).join(" ")], { input: sql, encoding: "utf8" })
    : spawnSync(args[0], args.slice(1), { input: sql, encoding: "utf8" });
  return { status: r.status, out: r.stdout || "", err: r.stderr || "" };
};
function opsCronCases() {
  let o = "";
  const ENABLE = read("supabase/ops/ops_cron_enable.sql"), DISABLE = read("supabase/ops/ops_cron_disable.sql"), CRON = read("tests/lib/cron-stub.sql");
  const JOBS = "select coalesce(string_agg(jobname || ' ' || schedule || ' ' || command, '; ' order by jobname, jobid), '') from cron.job";
  const count = (db, name) => one(db, `select count(*) from cron.job where jobname = '${name}'`);
  // both builds carry the ops migration (20261220000100_ops.sql, X4), so ops-check and ops-retention are scheduled too
  const cases = [
    ["production", shapes.production() + "\ninsert into bm_private.environment values (true, 'production');\n" + CRON, false],
    ["staging", shapes.staging() + CRON +
      "insert into cron.job (jobname, schedule, command) values ('habits-dispatch', '* * * * *', 'select 1');\n", true]];
  cases.forEach(([label, schema, withOps], i) => {
    const C = DB + "_cron" + i;
    asPg(["createdb", C]);
    try {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", C], schema);
      const reasons = () => { const r = pgRun(C, "set role service_role;\nselect habit_ops_status()->'reasons';"); return r.status === 0 ? r.out.trim() : "ERROR " + r.err.split("\n")[0]; };
      const st0 = reasons();
      const r1 = pgRun(C, ENABLE), r2 = pgRun(C, ENABLE);
      const jobs = one(C, JOBS);
      o += (r1.status === 0 && r2.status === 0 && count(C, "habits-cleanup") === "1" &&
        one(C, "select schedule || '|' || btrim(command) from cron.job where jobname = 'habits-cleanup'") === "17 4 * * *|select public.habit_cleanup()" ? "t" : "f") +
        `|ops_cron_enable.sql on a database marked ${label}, run twice: exactly one habits-cleanup job, 17 4 * * *, select public.habit_cleanup() (${jobs})${r1.status || r2.status ? " " + (r1.err + r2.err).split("\n").find((l) => /ERROR/.test(l)) : ""}\n`;
      o += (count(C, "ops-check") === "1" && count(C, "ops-retention") === "1" &&
          one(C, "select string_agg(schedule || '|' || btrim(command), ';' order by jobname) from cron.job where jobname in ('ops-check', 'ops-retention')") === "*/5 * * * *|select ops.ops_check();41 3 * * *|select ops.ops_retention()" ? "t" : "f") +
        `|ops_cron_enable.sql (${label}): ops-check */5 * * * * and ops-retention 41 3 * * * are scheduled once each\n`;
      o += (count(C, "habits-dispatch") === (withOps ? "1" : "0") ? "t" : "f") +
        `|ops_cron_enable.sql (${label}): schedules no habits-dispatch job (${withOps ? "the one already there is left alone" : "none exists"})\n`;
      const st = reasons();
      o += (/cleanup_not_scheduled/.test(st0) && /^\[/.test(st) && !/cleanup_not_scheduled/.test(st) ? "t" : "f") +
        `|ops_cron_enable.sql (${label}): habit_ops_status reported cleanup_not_scheduled before it and no longer does after (${st0} -> ${st})\n`;
      const d1 = pgRun(C, DISABLE), d2 = pgRun(C, DISABLE);
      o += (d1.status === 0 && d2.status === 0 && one(C, "select count(*) from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup')") === "0" &&
        count(C, "habits-dispatch") === (withOps ? "1" : "0") ? "t" : "f") +
        `|ops_cron_disable.sql (${label}), run twice: removes ops-check, ops-retention and habits-cleanup, leaves habits-dispatch alone (${one(C, JOBS)})\n`;
    } finally { asPg(["dropdb", C]); }
  });
  // refusals: an unmarked database, a database with an empty marker table, and a marked one without pg_cron
  const U = DB + "_cronu";
  asPg(["createdb", U]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", U], shapes.production() + "\ndrop schema bm_private cascade;\n" + CRON);
    const e = pgRun(U, ENABLE);
    o += (e.status !== 0 && /UNMARKED/.test(e.err) && one(U, "select count(*) from cron.job") === "0" ? "t" : "f") + "|ops_cron_enable.sql refuses an unmarked database (UNMARKED), no job scheduled\n";
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", U], "create schema bm_private; create table bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging')));");
    const e2 = pgRun(U, ENABLE), e3 = pgRun(U, DISABLE);
    o += (e2.status !== 0 && /UNMARKED/.test(e2.err) && e3.status !== 0 && one(U, "select count(*) from cron.job") === "0" ? "t" : "f") + "|ops_cron_enable.sql and ops_cron_disable.sql refuse a database with an empty marker table, no job scheduled\n";
  } finally { asPg(["dropdb", U]); }
  const N = DB + "_cronn";
  asPg(["createdb", N]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", N], shapes.production() + "\ninsert into bm_private.environment values (true, 'staging');\n");
    const d0 = dump(N);
    const e = pgRun(N, ENABLE);
    o += (e.status !== 0 && /pg_cron is required: enable it in Database -> Extensions/.test(e.err) && dump(N) === d0 ? "t" : "f") + "|ops_cron_enable.sql without pg_cron: refuses, naming Database -> Extensions, nothing changed\n";
  } finally { asPg(["dropdb", N]); }
  // a marked database without the Habits files: habits-cleanup is skipped with a NOTICE
  const H = DB + "_cronh";
  asPg(["createdb", H]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", H], shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => !/_habits/.test(f) && f < "supabase/migrations/20261220000500")) +
      "\ninsert into bm_private.environment values (true, 'production');\n" + CRON);
    const e = pgRun(H, ENABLE);
    o += (e.status === 0 && /NOTICE:.*habit_cleanup\(\) not installed/.test(e.err) && one(H, "select count(*) from cron.job where jobname = 'habits-cleanup'") === "0" ? "t" : "f") +
      "|ops_cron_enable.sql on a marked database without the Habits migrations: habits-cleanup skipped with a NOTICE, no error\n";
  } finally { asPg(["dropdb", H]); }
  return o;
}

// ================= supabase/ops/scheduler_enable.sql and scheduler_disable.sql (the habits-dispatch job) =================
// With tests/lib/cron-stub.sql for pg_cron and two minimal stand-ins: schema vault with vault.decrypted_secrets, and
// net.http_post. A local Postgres has no pg_cron or pg_net extension to install, so the scripts' two
// "create extension if not exists" lines (each checked to be there exactly once) are left out when they run here.
function schedulerCases() {
  let o = "";
  const CRON = read("tests/lib/cron-stub.sql");
  const EXT = ["create extension if not exists pg_cron;", "create extension if not exists pg_net;"];
  const rawEnable = read("supabase/ops/scheduler_enable.sql"), DISABLE = read("supabase/ops/scheduler_disable.sql");
  const extCount = EXT.map((l) => rawEnable.split(l).length - 1);
  o += (extCount.every((n) => n === 1) ? "t" : "f") + `|scheduler_enable.sql creates pg_cron and pg_net (one line each: ${extCount.join(", ")})\n`;
  const ENABLE = EXT.reduce((t, l) => t.replace(l, "-- (test: " + l.replace("create extension if not exists ", "").replace(";", "") + " stand-in already loaded)"), rawEnable);
  const STANDINS = `create schema if not exists vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema if not exists net;
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$ select 1::bigint $$;
`;
  const SECRETS = "insert into vault.decrypted_secrets values ('habits_dispatch_url', 'https://staging.example.test/api/habits/dispatch'), ('habits_dispatch_secret', 'x'), ('habits_vercel_bypass', '');";
  const U = "c5555555-5555-5555-5555-555555555555";
  const ROWS = `delete from public.habit_dispatch;
insert into public.habit_dispatch (kind, user_id, due_at, expires_at, status) values
  ('test', '${U}', now(), now() + interval '1 hour', 'pending'), ('test', '${U}', now(), now() + interval '1 hour', 'pending'),
  ('test', '${U}', now(), now() + interval '1 hour', 'claimed'), ('test', '${U}', now() - interval '1 hour', now(), 'sent');`;
  const STATUS = "select string_agg(status || ':' || coalesce(reason, '-'), ',' order by id) from public.habit_dispatch";
  const UNTOUCHED = "pending:-,pending:-,claimed:-,sent:-";
  const S = DB + "_sched";
  asPg(["createdb", S]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", S], shapes.production() + CRON + STANDINS + SECRETS +
      `\ninsert into auth.users (id, email, email_confirmed_at) values ('${U}', 'sched@example.test', now());\n` +
      // a marker table that also accepts an unknown name, for the 'unknown marker' case
      "alter table bm_private.environment drop constraint if exists environment_name_check;\n");
    const jobs = () => one(S, "select count(*) from cron.job where jobname = 'habits-dispatch'");
    const err1 = (r) => (r.err.split("\n").find((l) => /ERROR/.test(l)) || "").trim();
    const marks = [
      ["unmarked (no marker table)", "alter table if exists bm_private.environment_hidden rename to environment; alter table bm_private.environment rename to environment_hidden;", /UNMARKED database/],
      ["an empty marker table", "alter table if exists bm_private.environment_hidden rename to environment; delete from bm_private.environment;", /UNMARKED database/],
      ["an unknown marker ('qa')", "delete from bm_private.environment; insert into bm_private.environment values (true, 'qa');", /Unknown environment marker/],
      ["staging", "delete from bm_private.environment; insert into bm_private.environment values (true, 'staging');", null],
      ["production", "delete from bm_private.environment; insert into bm_private.environment values (true, 'production');", null]];
    for (const [label, setup, refusal] of marks) {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", S], "delete from cron.job;\n" + ROWS + "\n" + setup);
      if (refusal) {
        const e = pgRun(S, ENABLE);
        o += (e.status !== 0 && refusal.test(e.err) && jobs() === "0" ? "t" : "f") + `|scheduler_enable.sql on ${label}: refuses (${err1(e)}), no habits-dispatch job\n`;
        asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", S], "select cron.schedule('habits-dispatch', '* * * * *', 'select 1');");
        const d = pgRun(S, DISABLE);
        o += (d.status !== 0 && refusal.test(d.err) && jobs() === "1" && one(S, STATUS) === UNTOUCHED ? "t" : "f") +
          `|scheduler_disable.sql on ${label}: refuses (${err1(d)}); the job and the queued rows stay (${one(S, STATUS)})\n`;
        continue;
      }
      const e1 = pgRun(S, ENABLE), e2 = pgRun(S, ENABLE);
      const job = one(S, "select schedule || '|' || active::text || '|' || (command like '%net.http_post(%')::text || '|' || (command like '%habits_dispatch_url%' and command like '%habits_dispatch_secret%' and command like '%habits_vercel_bypass%')::text from cron.job where jobname = 'habits-dispatch'");
      o += (e1.status === 0 && e2.status === 0 && jobs() === "1" && job === "* * * * *|true|true|true" ? "t" : "f") +
        `|scheduler_enable.sql on ${label}, run twice: exactly one habits-dispatch job, every minute, posting to the Vault URL with the Vault secrets (${job})${e1.status || e2.status ? " " + err1(e1.status ? e1 : e2) : ""}\n`;
      const d1 = pgRun(S, DISABLE);
      o += (d1.status === 0 && jobs() === "0" && one(S, STATUS) === "cancelled:scheduler_off,cancelled:scheduler_off,cancelled:scheduler_off,sent:-" ? "t" : "f") +
        `|scheduler_disable.sql on ${label}: unschedules habits-dispatch and cancels the pending and claimed rows (reason scheduler_off), sent rows stay (${one(S, STATUS)})${d1.status ? " " + err1(d1) : ""}\n`;
      const d2 = pgRun(S, DISABLE);
      o += (d2.status === 0 && jobs() === "0" ? "t" : "f") + `|scheduler_disable.sql on ${label}: safe to run again\n`;
    }
    // marked, but the Vault secrets are missing: refuses, nothing scheduled
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", S], "delete from cron.job; delete from vault.decrypted_secrets where name = 'habits_vercel_bypass';");
    const v = pgRun(S, ENABLE);
    o += (v.status !== 0 && /Create the three Vault secrets first/.test(v.err) && jobs() === "0" ? "t" : "f") + `|scheduler_enable.sql with a Vault secret missing: refuses (${err1(v)}), no job\n`;
  } finally { asPg(["dropdb", S]); }
  return o;
}

// ================= every function the migrations create has a fixed search_path =================
// Functions in schemas public and bm_private on the production build (supabase/migrations), minus extension members
// (pgcrypto) and whatever tests/habits/supabase-stub.sql defines, must carry search_path in proconfig.
function searchPathCase() {
  const P = DB + "_sp", Q = DB + "_spstub";
  const FNS = "select coalesce(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || '#' || " +
    "(exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'))::text, ';' order by 1), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace " +
    "where n.nspname in ('public', 'bm_private') and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')";
  asPg(["createdb", P]); asPg(["createdb", Q]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", P], shapes.production());
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", Q], shapes.stub());
    const stub = new Set(one(Q, FNS).split(";").filter(Boolean).map((x) => x.split("#")[0]));
    const all = one(P, FNS).split(";").filter(Boolean).map((x) => x.split("#")).filter(([f]) => !stub.has(f));
    const offenders = all.filter(([, fixed]) => fixed !== "true").map(([f]) => f);
    return (all.length >= 50 && !offenders.length ? "t" : "f") +
      `|every function in public and bm_private created by supabase/migrations has a fixed search_path (${all.length} functions${offenders.length ? "; offenders: " + offenders.join(", ") : ""})\n`;
  } finally { asPg(["dropdb", P]); asPg(["dropdb", Q]); }
}

// ================= upgrade path: the existing staging project (frozen fixture, tests/fixtures/staging-993ecb1.sql) =================
// stub + the fixture + a tester with habits rows + the staging marker, then today's setup-all.sql (C3 case 7)
function upgradeCase() {
  let o = "";
  const lst = FILES.filter((f) => /supabase\/staging\/habits\/(001_habits|005_xp|006_xp_rewards)\.sql$/.test(f));
  o += (!lst.length ? "t" : "f") + "|upgrade: `node tools/build-staging-setup.mjs --list` has no staging 001_habits.sql, 005_xp.sql or 006_xp_rewards.sql" + (lst.length ? " (" + lst.join(", ") + ")" : "") + "\n";
  const T = "a7111111-1111-1111-1111-111111111111", H = "a7222222-2222-2222-2222-222222222222";
  const U = DB + "_up";
  asPg(["createdb", U]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", U], shapes.stub() + read("tests/fixtures/staging-993ecb1.sql") + `
insert into auth.users (id, email, email_confirmed_at) values ('${T}', 'tester@upgrade.test', now());
select habit_enroll_tester('tester@upgrade.test');
insert into habit_settings (user_id, time_zone) values ('${T}', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date) values ('${H}', '${T}', 'Walk', 'binary', 'daily', current_date - 3);
insert into habit_revisions values ('${H}', '${T}', current_date - 3, 1, 127);
insert into habit_entries (habit_id, user_id, local_date, value) values ('${H}', '${T}', current_date - 1, 1), ('${H}', '${T}', current_date, 1);
` + shapes.markStaging());
    const before = one(U, "select (select count(*) from habits) || ':' || (select count(*) from habit_entries) || ':' || (select count(*) from habit_settings)");
    const e = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", U], read("supabase/staging/setup-all.sql")));
    o += (!e ? "t" : "f") + "|upgrade: today's setup-all.sql applies cleanly on the existing staging project (frozen 993ecb1 fixture, marked staging)" + (e ? " " + e.split("\n").find((l) => /ERROR/.test(l)) : "") + "\n";
    if (!e) {
      const kept = one(U, `select (select string_agg(user_id::text, ',') from habit_testers) || '|' || (select count(*) from habits where id = '${H}') || ':' || (select count(*) from habit_entries where habit_id = '${H}') || ':' || (select count(*) from habit_settings where user_id = '${T}') || '|' || habit_access_ok_id('${T}')`);
      o += (kept === `${T}|1:2:1|true` && before === "1:2:1" ? "t" : "f") + `|upgrade: the tester stays on the testers list and keeps access, and the existing habits rows stay (${kept})\n`;
      const mode = one(U, "select count(*) || ':' || min(mode) from habit_config");
      o += (mode === "1:testers" ? "t" : "f") + `|upgrade: habit_config ends with one row, mode 'testers' (${mode})\n`;
      const pol = one(U, `select count(*) || '#' || count(*) filter (where coalesce(qual, '') || coalesce(with_check, '') like '%habit_access_ok()%' and coalesce(qual, '') || coalesce(with_check, '') not like '%habit_testers%')
        || '#' || coalesce(string_agg(tablename || '.' || policyname, ', ') filter (where not (coalesce(qual, '') || coalesce(with_check, '') like '%habit_access_ok()%') or coalesce(qual, '') || coalesce(with_check, '') like '%habit_testers%'), '')
        from pg_policies where schemaname = 'public' and (tablename like 'habit\\_%' or tablename = 'habits')`);
      const [n, good, bad] = pol.split("#");
      o += (+n > 0 && n === good ? "t" : "f") + `|upgrade: every habits policy (${n}) uses habit_access_ok() and none names habit_testers${bad ? " (not: " + bad + ")" : ""}\n`;
    }
  } finally { asPg(["dropdb", U]); }
  return o;
}

try {
  asPg(["createdb", DB]);
  // the staging shape, twice (every part must run again safely), then the Habits checks
  const sql = STAGING + shapes.join(FILES) + CONSENT + read("tests/habits/db.test.sql");
  out = asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DB], sql);
  // XP: an account with history before XP existed (xp.pre.sql), then the XP part twice (it must run safely again), then xp.test.sql
  const XDB = DB + "_xp";
  asPg(["createdb", XDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", XDB], before(XP) + CONSENT + read("tests/habits/xp.pre.sql") + part(XP) + part(XP) + read("tests/habits/xp.test.sql"));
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
    const bucket = asPg(["psql", "-tAX", SDB, "-c", "select file_size_limit || ' ' || allowed_mime_types::text || ' ' || public from storage.buckets where id = 'progress-photos'"]).trim();
    out += (bucket === "4194304 {image/jpeg,image/png} false" ? "t" : "f") + "|setup-all.sql: the progress-photos bucket ends private, 4 MB, JPEG and PNG (" + bucket + ")\n";
    const other = asPg(["psql", "-tAX", SDB, "-c", "select count(*) from pg_class where relname = 'bm_' || 'environment'"]).trim();
    let tracked = "";
    try { tracked = execFileSync("git", ["grep", "-n", "bm_" + "environment"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { if (e.status !== 1) tracked = "git grep failed: " + e.message; }
    out += (other === "0" && tracked === "" ? "t" : "f") + "|the only marker is bm_private.environment: no public.bm_" + "environment in the database or in any tracked file" + (tracked ? " " + tracked.split("\n")[0] : "") + "\n";
    // running setup-all.sql again never rewrites anyone's reminder settings or devices (no migration updates user rows)
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB], `insert into auth.users (id, email, email_confirmed_at) values ('a5111111-1111-1111-1111-111111111111', 'rerun@example.test', now());
select habit_enroll_tester('rerun@example.test');
insert into habit_settings (user_id, time_zone) values ('a5111111-1111-1111-1111-111111111111', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date, reminder_enabled, reminder_time) values ('a5222222-2222-2222-2222-222222222222', 'a5111111-1111-1111-1111-111111111111', 'Walk', 'binary', 'daily', current_date, true, '18:00');
insert into habit_revisions values ('a5222222-2222-2222-2222-222222222222', 'a5111111-1111-1111-1111-111111111111', current_date, 1, 127);
insert into habit_devices (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret) values ('a5111111-1111-1111-1111-111111111111', gen_random_uuid(), 'https://push.example.test/rerun', md5('rerun'), 'p', 'a');`);
    const REM = "select (select reminder_enabled || ':' || reminder_time from habits where id = 'a5222222-2222-2222-2222-222222222222') || '|' || (select enabled || ':' || coalesce(disabled_reason, '-') from habit_devices where endpoint = 'https://push.example.test/rerun')";
    const r1 = one(SDB, REM);
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB], SETUP);
    const r2 = one(SDB, REM);
    out += (r1 === "true:18:00:00|true:-" && r2 === r1 ? "t" : "f") + `|setup-all.sql run again on a staging project with a reminder and a device: reminder_enabled and the device's enabled flag unchanged (${r1} -> ${r2})\n`;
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
    out += (/PRODUCTION/.test(e4) && dump(G2) === d2 ? "t" : "f") + "|guard, second check: setup-all.sql still refuses profiles without the staging member_invites table, even when marked staging\n";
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
  // the staging-only helpers (admin.sql and the 1,500 check-in seed and its cleanup): covered by every guard case above
  // (the walk over supabase/staging), never in --list, and (3) a brand-new database run alone: each refuses (only
  // setup-all.sql has the brand-new branch)
  const HELPERS = ["supabase/staging/habits/admin.sql", "supabase/staging/habits/seed_1500.sql", "supabase/staging/habits/cleanup_1500.sql"];
  out += (HELPERS.every((p) => STAGED.includes(p)) && !HELPERS.some((p) => FILES.includes(p) || SETUP.includes(path.basename(p))) ? "t" : "f") +
    "|staging helpers: admin.sql, seed_1500.sql and cleanup_1500.sql exist, are in every guard case above (production, unmarked, empty marker) and are not in --list or setup-all.sql\n";
  const G4 = DB + "_g4";
  asPg(["createdb", G4]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G4], "create schema if not exists auth; create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);");
    const d0 = dump(G4);
    for (const p of HELPERS) {
      const e = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", G4], read(p)));
      out += (/Run setup-all\.sql on a brand-new project first/.test(e) && dump(G4) === d0 ? "t" : "f") + "|guard (3): " + p.replace("supabase/staging/", "") + " alone on a brand-new database (no marker table) refuses, schema dump identical\n";
    }
  } finally { asPg(["dropdb", G4]); }
  // seed_1500.sql and cleanup_1500.sql on a database marked 'staging': Progress numbers, a second run, and a cleanup that
  // removes exactly the seeded habits
  const SDB2 = DB + "_seed";
  asPg(["createdb", SDB2]);
  try {
    const ME = "5eed0000-0000-0000-0000-000000000001", OTHER = "5eed0000-0000-0000-0000-000000000002";
    const OWN = "5eed0000-0000-0000-0000-0000000000a1", THEIRS = "5eed0000-0000-0000-0000-0000000000b1";
    // MED-1: two habits the account made by hand, each in its own transaction (so neither shares the seed's created_at):
    // "Seed · Mine" (the seed's name prefix) and "Seed · Walk" (exactly one of the five seeded names, binary and daily)
    const MINE = "5eed0000-0000-0000-0000-0000000000a2", HWALK = "5eed0000-0000-0000-0000-0000000000a3";
    const PLACE = "5eed0000-0000-0000-0000-000000000003", DUP1 = "5eed0000-0000-0000-0000-000000000004", DUP2 = "5eed0000-0000-0000-0000-000000000005";
    // LOW-1: an account with no time zone yet (no habit_settings row), one with 26 active habits and one with 96 in all
    const NOTZ = "5eed0000-0000-0000-0000-000000000006", FULLA = "5eed0000-0000-0000-0000-000000000007", FULLT = "5eed0000-0000-0000-0000-000000000008";
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], STAGING + `
insert into auth.users (id, email, email_confirmed_at) values ('${ME}', 'Seed.Me@example.test', now()), ('${OTHER}', 'seed.other@example.test', now());
insert into habit_settings (user_id, time_zone) values ('${ME}', 'Europe/Prague'), ('${OTHER}', 'America/New_York');
-- LOW-2: an account whose email is the placeholder, and two accounts whose emails differ only in case (all with a time
-- zone, so only the email lookup can stop the seed)
insert into auth.users (id, email, email_confirmed_at) values ('${PLACE}', 'You@Example.com', now()), ('${DUP1}', 'dup@example.test', now()), ('${DUP2}', 'DUP@example.test', now());
insert into habit_settings (user_id, time_zone) values ('${PLACE}', 'Europe/Prague'), ('${DUP1}', 'Europe/Prague'), ('${DUP2}', 'Europe/Prague');
insert into auth.users (id, email, email_confirmed_at) values ('${NOTZ}', 'no.tz@example.test', now()), ('${FULLA}', 'full.active@example.test', now()), ('${FULLT}', 'full.total@example.test', now());
insert into habit_settings (user_id, time_zone) values ('${FULLA}', 'Europe/Prague'), ('${FULLT}', 'Europe/Prague');
insert into habits (user_id, name, kind, cadence, start_date) select '${FULLA}', 'Active ' || g, 'binary', 'daily', current_date - 10 from generate_series(1, 26) g;
insert into habits (user_id, name, kind, cadence, start_date) select '${FULLT}', 'Active ' || g, 'binary', 'daily', current_date - 10 from generate_series(1, 20) g;
insert into habits (user_id, name, kind, cadence, start_date, archived_at, archived_on)
  select '${FULLT}', 'Archived ' || g, 'binary', 'daily', current_date - 10, now(), current_date - 1 from generate_series(1, 76) g;
insert into habits (id, user_id, name, kind, cadence, start_date) values
  ('${OWN}', '${ME}', 'Stretch', 'binary', 'daily', habit_today_for('${ME}') - 10),
  ('${THEIRS}', '${OTHER}', 'Seed · not mine', 'binary', 'daily', habit_today_for('${OTHER}') - 10);
insert into habit_revisions (habit_id, user_id, effective_from, target, days) values
  ('${OWN}', '${ME}', habit_today_for('${ME}') - 10, 1, 127), ('${THEIRS}', '${OTHER}', habit_today_for('${OTHER}') - 10, 1, 127);
insert into habit_entries (habit_id, user_id, local_date, value)
  select '${OWN}'::uuid, '${ME}'::uuid, habit_today_for('${ME}') - g, 1 from generate_series(1, 3) g
  union all select '${THEIRS}'::uuid, '${OTHER}'::uuid, habit_today_for('${OTHER}') - g, 1 from generate_series(1, 4) g;`);
    for (const [id, name] of [[MINE, "Seed · Mine"], [HWALK, "Seed · Walk"]]) asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], `begin;
insert into habits (id, user_id, name, kind, cadence, start_date) values ('${id}', '${ME}', '${name}', 'binary', 'daily', habit_today_for('${ME}') - 10);
insert into habit_revisions (habit_id, user_id, effective_from, target, days) values ('${id}', '${ME}', habit_today_for('${ME}') - 10, 1, 127);
insert into habit_entries (habit_id, user_id, local_date, value) select '${id}'::uuid, '${ME}'::uuid, habit_today_for('${ME}') - g, 1 from generate_series(1, 2) g;
commit;`);
    const withEmail = (p, email) => { const s = read(p); if (!s.includes("'you@example.com';  -- EDIT")) throw new Error(p + ": no EDIT line"); return s.replace("'you@example.com';  -- EDIT", `'${email}';  -- EDIT`); };
    // the Progress numbers the page shows: lifetime stats over everything up to today (p_before: next Monday)
    const STATS = `select habit_lifetime_stats_for('${ME}', habit_week_start(habit_today_for('${ME}')) + 7, habit_today_for('${ME}'))`;
    const SNAP = `select (select count(*) from habits where user_id = '${OTHER}') || ':' || (select count(*) from habit_entries where user_id = '${OTHER}')
      || '|' || (select count(*) from habits where id = '${OWN}') || ':' || (select count(*) from habit_entries where habit_id = '${OWN}')
      || '|' || (select string_agg(h.name || ':' || (select count(*) from habit_entries e where e.habit_id = h.id), ',' order by h.id) from habits h where h.id in ('${MINE}', '${HWALK}'))`;
    const base = JSON.parse(one(SDB2, STATS)), snap0 = one(SDB2, SNAP);
    const xp0 = one(SDB2, `select habit_xp_state_for('${ME}')->>'total'`);
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], withEmail("supabase/staging/habits/seed_1500.sql", "seed.me@EXAMPLE.test"));
    const seeded = JSON.parse(one(SDB2, STATS));
    const shape = one(SDB2, `select count(*) || ':' || count(distinct h.id) || ':' || min(e.local_date - habit_today_for('${ME}')) || ':' || max(e.local_date - habit_today_for('${ME}'))
      from habit_entries e join habits h on h.id = e.habit_id where h.user_id = '${ME}' and h.name like 'Seed · %' and h.id not in ('${MINE}', '${HWALK}')`);
    const century = /\["flame", "Century", "100 check-ins", pl\.checks >= (\d+)\]/.exec(read("assets/js/habits/app.js"));
    out += (seeded.checks - base.checks === 1500 && shape === "1500:5:-300:-1" ? "t" : "f") +
      `|seed_1500: 5 seeded habits × 300 days (the days before today; today left open) add exactly 1,500 to Progress 'Check-ins' (${base.checks} -> ${seeded.checks}; ${shape})\n`;
    out += (century && base.checks < +century[1] && seeded.checks >= +century[1] ? "t" : "f") +
      `|seed_1500: the Century badge's threshold in app.js (${century ? century[1] : "not found"} check-ins) is reached after the seed and not before (${base.checks} -> ${seeded.checks})\n`;
    out += (one(SDB2, SNAP) === snap0 ? "t" : "f") + "|seed_1500: the account's own habits (\"Stretch\", and the hand-made \"Seed · Mine\" and \"Seed · Walk\") and another account's \"Seed · \" habit are unchanged\n";
    const again = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], withEmail("supabase/staging/habits/seed_1500.sql", "seed.me@example.test")));
    out += (/ALREADY SEEDED/.test(again) && JSON.parse(one(SDB2, STATS)).checks === seeded.checks ? "t" : "f") + "|seed_1500 run a second time refuses (ALREADY SEEDED) and adds nothing\n";
    // LOW-2: the email lookup is strict (exactly one account) and the placeholder is refused, in both scripts
    const ALL = "select count(*) || ':' || (select count(*) from habit_entries) from habits";
    const all0 = one(SDB2, ALL);
    for (const p of ["supabase/staging/habits/seed_1500.sql", "supabase/staging/habits/cleanup_1500.sql"]) {
      const f = path.basename(p, ".sql");
      const run = (sql) => errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], sql));
      const placeholder = run(read(p));
      out += (/still the placeholder you@example\.com/.test(placeholder) && one(SDB2, ALL) === all0 ? "t" : "f") +
        `|${f} with the email line left unedited refuses (the placeholder you@example.com), even though an account 'You@Example.com' exists; nothing changed\n`;
      const nobody = run(withEmail(p, "nobody@example.test"));
      out += (/No account with the email "nobody@example\.test"/.test(nobody) && one(SDB2, ALL) === all0 ? "t" : "f") + `|${f} with an email no account has refuses (No account with the email); nothing changed\n`;
      const several = run(withEmail(p, "Dup@Example.test"));
      out += (/More than one account has the email "Dup@Example\.test"/.test(several) && one(SDB2, ALL) === all0 ? "t" : "f") +
        `|${f} with an email two accounts share (ignoring case) refuses (More than one account); nothing changed\n`;
    }
    // LOW-1: the seed's other refusals: no time zone yet, and no room under the limits (30 active, 100 in all)
    {
      const run = (email) => errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], withEmail("supabase/staging/habits/seed_1500.sql", email)));
      const notz = run("no.tz@example.test");
      out += (/No time zone for this account yet/.test(notz) && one(SDB2, ALL) === all0 ? "t" : "f") + "|seed_1500 for an account with no time zone yet (no habit_settings row) refuses; nothing changed\n";
      const active = run("full.active@example.test");
      out += (/Not enough room for 5 more habits/.test(active) && one(SDB2, ALL) === all0 ? "t" : "f") + "|seed_1500 for an account with 26 active habits (5 more would pass 30) refuses; nothing changed\n";
      const total = run("full.total@example.test");
      out += (/Not enough room for 5 more habits/.test(total) && one(SDB2, ALL) === all0 ? "t" : "f") + "|seed_1500 for an account with 96 habits in all (20 active; 5 more would pass 100) refuses; nothing changed\n";
    }
    out += (/select id into strict u from auth\.users/.test(read("supabase/staging/habits/seed_1500.sql")) && /select id into strict u from auth\.users/.test(read("supabase/staging/habits/cleanup_1500.sql")) ? "t" : "f") +
      "|seed_1500 and cleanup_1500 look the account up with select … into strict\n";
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], withEmail("supabase/staging/habits/cleanup_1500.sql", "seed.me@example.test"));
    const after = JSON.parse(one(SDB2, STATS));
    const left = one(SDB2, `select (select count(*) from habits where user_id = '${ME}' and name like 'Seed · %' and id not in ('${MINE}', '${HWALK}')) || ':' || (select count(*) from habit_entries e where not exists (select 1 from habits h where h.id = e.habit_id))
      || ':' || (select count(*) from habit_xp_awards a where a.user_id = '${ME}' and a.habit_id not in ('${OWN}', '${MINE}', '${HWALK}'))`);
    out += (left === "0:0:0" && after.checks === base.checks && one(SDB2, SNAP) === snap0 ? "t" : "f") +
      `|cleanup_1500 removes exactly the 5 seeded habits, their check-ins and XP; the account's own habits (the hand-made "Seed · Mine" and "Seed · Walk" included, with their check-ins) and another account's "Seed · " habit stay (${left}; checks ${after.checks}, was ${base.checks})\n`;
    out += (one(SDB2, `select habit_xp_state_for('${ME}')->>'total'`) === xp0 ? "t" : "f") + `|cleanup_1500: the account's XP is recalculated back to what it was before the seed (${xp0})\n`;
    const twice = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", SDB2], withEmail("supabase/staging/habits/cleanup_1500.sql", "seed.me@example.test")));
    out += (twice === "" && one(SDB2, SNAP) === snap0 ? "t" : "f") + "|cleanup_1500 run again with nothing left to remove changes nothing\n";
  } finally { asPg(["dropdb", SDB2]); }
  // account deletion with Habits data (tests/habits/delete.test.sql), on BOTH shapes: the production-only build and the
  // staging build; each in its own database so the fixtures meet nothing else
  for (const [tag, shape] of [["_dp", shapes.production()], ["_ds", STAGING]]) {
    const DDB = DB + tag;
    asPg(["createdb", DDB]);
    try {
      out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", DDB], shape + CONSENT + read("tests/habits/delete.test.sql"));
    } finally { asPg(["dropdb", DDB]); }
  }
  // progress photos and body measurements (supabase/migrations/20261220000400_progress_photos_measurements.sql), with a
  // stand-in for Supabase Storage, on three databases: the production shape (migrations only), the staging shape
  // (setup-all's parts, twice) and "upgraded staging", the existing staging project upgraded (the frozen 993ecb1 build,
  // tests/fixtures/staging-993ecb1.sql, which holds the retired staging 007 and 008, then today's parts, twice).
  // tests/habits/photos.test.sql runs on each; its lines get the database's name in front.
  const PH = read(PHOTO_MIGRATION), PH_TEST = CONSENT + read("tests/habits/photos.test.sql");
  const tag = (name, text) => text.split("\n").filter((l) => /^[tf]\|/.test(l)).map((l) => l.slice(0, 2) + name + ": " + l.slice(2)).join("\n") + "\n";
  out += (shapes.migrationFiles().includes(PHOTO_MIGRATION) && FILES.includes(PHOTO_MIGRATION) && !FILES.some((f) => /007_photos_measurements/.test(f))
    && !fs.existsSync(path.join(root, "supabase/staging/habits/007_photos_measurements.sql")) ? "t" : "f")
    + "|photos: the migration is in supabase/migrations and in --list; staging 007 is out of --list and deleted\n";
  const LEGACY = shapes.stub() + read("tests/fixtures/staging-993ecb1.sql") + shapes.markStaging() + shapes.join(FILES) + shapes.join(FILES);
  const PHOTO_DBS = [
    ["production", DB + "_php", shapes.production() + PH],
    ["staging", DB + "_phs", STAGING + shapes.join(FILES)],
    ["upgraded staging", DB + "_phl", LEGACY],
  ];
  // the photo schema as the catalog sees it: columns, defaults, constraints, indexes, triggers, policies, the bucket
  const SIGNATURE = `select string_agg(x, E'\\n' order by x) from (
    select 'col ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') x
      from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where c.relnamespace = 'public'::regnamespace and c.relname in ('body_measurements', 'progress_photo_sessions', 'progress_photos', 'photo_consents', 'photo_limits') and a.attnum > 0 and not a.attisdropped
    union all select 'con ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint
     where conrelid in ('public.body_measurements'::regclass, 'public.progress_photo_sessions'::regclass, 'public.progress_photos'::regclass, 'public.photo_consents'::regclass, 'public.photo_limits'::regclass)
    union all select 'idx ' || pg_get_indexdef(indexrelid) from pg_index
     where indrelid in ('public.body_measurements'::regclass, 'public.progress_photo_sessions'::regclass, 'public.progress_photos'::regclass, 'public.photo_consents'::regclass)
    union all select 'trg ' || tgrelid::regclass || ' ' || tgname || ' ' || tgfoid::regproc from pg_trigger
     where not tgisinternal and tgrelid in ('public.body_measurements'::regclass, 'public.progress_photo_sessions'::regclass, 'public.progress_photos'::regclass, 'public.photo_consents'::regclass)
    union all select 'pol ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || permissive || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '')
      from pg_policies where tablename in ('body_measurements', 'progress_photo_sessions', 'progress_photos', 'photo_consents', 'photo_limits') or (schemaname = 'storage' and policyname like 'progress-photos:%')
    union all select 'bucket ' || id || ' ' || public || ' ' || file_size_limit || ' ' || allowed_mime_types::text from storage.buckets where id = 'progress-photos'
    union all select 'limits ' || sessions || ' ' || files || ' ' || bytes from public.photo_limits) s`;
  // every client upsert in assets/js (the vendored library aside): its table and onConflict columns. PostgREST sends
  // them as ON CONFLICT (<columns>), which Postgres refuses (42P10) unless they are exactly a unique key of the table.
  const UPSERTS = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "vendor") walk(p); continue; }
      if (!/\.js$/.test(e.name)) continue;
      for (const m of fs.readFileSync(p, "utf8").matchAll(/\.from\(\s*["']([a-z_]+)["']\s*\)\s*\.upsert\([^;]*?onConflict:\s*["']([a-z_, ]+)["']/g)) UPSERTS.push({ file: path.relative(root, p), table: m[1], cols: m[2] });
    }
  })(path.join(root, "assets/js"));
  out += (UPSERTS.length >= 5 && UPSERTS.some((u) => u.table === "body_measurements") ? "t" : "f") + "|client upserts: found in assets/js, the measurements sheet's among them (" + UPSERTS.length + ")\n";
  const CONFLICT_SQL = `create function pg_temp.t_conflict(t text, cols text) returns text language plpgsql as $$
    begin
      if to_regclass('public.' || quote_ident(t)) is null then return 'absent'; end if;
      execute format('explain insert into public.%I select * from public.%I limit 0 on conflict (%s) do nothing', t, t, cols);
      return 'ok';
    exception when others then return sqlstate || ' ' || sqlerrm;
    end $$;
    select string_agg(x, E'\\n') from (` + UPSERTS.map((u) => `select '${u.file} ${u.table} (${u.cols}): ' || pg_temp.t_conflict('${u.table}', '${u.cols}') x`).join(" union all ") + `) s;`;
  // the sweep's query, as the planner runs it inside photo_orphans (auto_explain prints nested plans to the client)
  const PLAN_SQL = `load 'auto_explain'; set auto_explain.log_min_duration = 0; set auto_explain.log_nested_statements = on;
    set auto_explain.log_level = notice; set client_min_messages = notice; set role service_role; select count(*) from public.photo_orphans(1000);`;
  const psqlAll = (db, sql) => {
    const args = ["psql", "-q", "-X", "-tA", "-v", "ON_ERROR_STOP=1", db];
    const r = process.getuid && process.getuid() === 0 ? spawnSync("su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")], { input: sql, encoding: "utf8" })
      : spawnSync(args[0], args.slice(1), { input: sql, encoding: "utf8" });
    return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
  };
  const sig = {};
  for (const [name, db, build] of PHOTO_DBS) {
    asPg(["createdb", db]);
    try {
      asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db], build);
      sig[name] = asPg(["psql", "-tAX", db, "-c", SIGNATURE]).trim();
      const bucket = asPg(["psql", "-tAX", db, "-c", "select file_size_limit || ' ' || allowed_mime_types::text from storage.buckets where id = 'progress-photos'"]).trim();
      out += (bucket === "4194304 {image/jpeg,image/png}" ? "t" : "f") + "|" + name + ": the progress-photos bucket is 4 MB, JPEG and PNG (" + bucket + ")\n";
      // production may not have a staging-only table yet ('absent'); every target that exists must be a unique key
      const conflicts = asPg(["psql", "-q", "-X", "-tA", "-v", "ON_ERROR_STOP=1", db], CONFLICT_SQL).trim().split("\n");
      // health_consents arrives with the consent migration (X6, C1 #9); until that file is in supabase/migrations its
      // table is absent on every build, and photos.js's upsert into it is the only one allowed to point at nothing
      const consentLanded = fs.existsSync(path.join(__dirname, "../../supabase/migrations/20261220000200_consent.sql"));
      const bad = conflicts.filter((l) => !/: ok$/.test(l) && !(name === "production" && /: absent$/.test(l)) && !(!consentLanded && / health_consents \(user_id\): absent$/.test(l)));
      out += (conflicts.length === UPSERTS.length && !bad.length && conflicts.some((l) => /^\S+ body_measurements .*: ok$/.test(l)) ? "t" : "f")
        + "|" + name + ": client upserts: every onConflict target in assets/js is a unique key of its table" + (bad.length ? " [" + bad.join("; ") + "]" : "") + "\n";
      // a statement that stops the file is a named failure; the lines it printed before stopping (the catalog checks)
      // are still counted, and the cases below still run
      const ran = psqlAll(db, PH_TEST);
      out += tag(name, ran.out);
      out += (ran.code === 0 ? "t" : "f") + "|" + name + ": photos.test.sql runs to the end" + (ran.code === 0 ? "" : " [" + ran.out.split("\n").filter((l) => /ERROR/.test(l)).slice(0, 2).join(" / ") + "]") + "\n";
      // with the test's files and photo rows in place: the sweep's query joins the tables once (no per-file subquery)
      const plan = psqlAll(db, PLAN_SQL);
      const nested = plan.out.split(/NOTICE:\s+duration:/).filter((p) => /storage\.objects/.test(p));
      out += (plan.code === 0 && nested.length === 1 && !/SubPlan/.test(nested[0]) ? "t" : "f")
        + "|" + name + ": photo_orphans reads storage.objects, the accounts and the photo rows once each, with no subquery per file"
        + (plan.code === 0 && nested.length === 1 && !/SubPlan/.test(nested[0]) ? "" : " [" + plan.out.replace(/\s+/g, " ").slice(0, 600) + "]") + "\n";
    } finally { asPg(["dropdb", db]); }
  }
  out += (sig.staging && sig.staging === sig["upgraded staging"] ? "t" : "f") + "|photos: the existing staging project upgraded from its 993ecb1 build, 007 included, ends with exactly the photo schema of a fresh staging build: columns, constraints, indexes, triggers, policies, bucket and limits"
    + (sig.staging === sig["upgraded staging"] ? "" : " " + JSON.stringify(diffLines(sig.staging || "", sig["upgraded staging"] || ""))) + "\n";
  // staging adds two things on top: the overlay's members-only rules and Habits' measurement XP trigger (staging 006)
  const stagingOnly = (l) => / members only /.test(l) || /^trg body_measurements body_measurements_xp /.test(l);
  const prodSig = (sig.production || "").split("\n").filter((l) => !stagingOnly(l)).join("\n"), stagingSig = (sig.staging || "").split("\n").filter((l) => !stagingOnly(l)).join("\n");
  out += (prodSig && prodSig === stagingSig ? "t" : "f") + "|photos: production and staging have the same photo schema apart from the staging gate's members-only rules and Habits' measurement XP trigger"
    + (prodSig === stagingSig ? "" : " " + JSON.stringify(diffLines(prodSig, stagingSig))) + "\n";
  // the migration refuses a server older than PostgreSQL 15 (unique nulls not distinct), before it changes anything:
  // current_setting('server_version_num') is made to answer 140000 for that one run
  const VDB = DB + "_phv";
  asPg(["createdb", VDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", VDB], shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => f !== PHOTO_MIGRATION)));
    const err = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", VDB], `create schema t_old;
      create function t_old.current_setting(text) returns text language sql as $$ select case when $1 = 'server_version_num' then '140000' else pg_catalog.current_setting($1) end $$;
      set search_path = t_old, pg_catalog, public;\n` + PH));
    const left = asPg(["psql", "-tAX", VDB, "-c", "select (to_regclass('public.progress_photos') is null and to_regclass('public.photo_limits') is null and to_regclass('public.photo_consents') is null)::text"]).trim();
    out += (/Needs PostgreSQL 15\+/.test(err) && left === "true" ? "t" : "f") + "|photos: on a server older than PostgreSQL 15 the migration stops with 'Needs PostgreSQL 15+' and creates nothing"
      + (/Needs PostgreSQL 15\+/.test(err) && left === "true" ? "" : " [" + err.split("\n")[0] + ", nothing created: " + left + "]") + "\n";
  } finally { asPg(["dropdb", VDB]); }
  // the migration with no bm_private schema at all and no consent migration (the consent attach block is skipped), then with a consent helper
  // present (it is called, and its trigger lands on the three photo and measurement tables)
  const NDB = DB + "_phn";
  asPg(["createdb", NDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", NDB], shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => !/_environment\.sql$|_consent\.sql$|_members\.sql$/.test(f) && f <= PHOTO_MIGRATION)));
    const none = asPg(["psql", "-tAX", NDB, "-c", "select to_regnamespace('bm_private') is null and to_regclass('public.progress_photos') is not null and to_regclass('public.photo_consents') is not null"]).trim();
    out += (none === "t" ? "t" : "f") + "|photos: the migration applies with no bm_private schema (the guarded consent attach is skipped)\n";
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", NDB], `create schema bm_private;
      create function bm_private.t_consent_stub() returns trigger language plpgsql as $$ begin return new; end $$;
      create function bm_private.attach_health_consent() returns void language plpgsql as $$
      declare t text; begin
        foreach t in array array['body_measurements', 'progress_photo_sessions', 'progress_photos'] loop
          execute format('drop trigger if exists bm_10_health_consent on public.%I', t);
          execute format('create trigger bm_10_health_consent before insert on public.%I for each row execute function bm_private.t_consent_stub()', t);
        end loop; end $$;` + PH);
    // byte order (collate "C"): CI's Postgres image sorts with en_US, which ignores the underscores and would put progress_photos first
    const got = asPg(["psql", "-tAX", NDB, "-c", "select string_agg(tgrelid::regclass::text, ',' order by tgrelid::regclass::text collate \"C\") from pg_trigger where tgname = 'bm_10_health_consent'"]).trim();
    out += (got === "body_measurements,progress_photo_sessions,progress_photos" ? "t" : "f") + "|photos: with the consent helper installed, the migration's last block attaches the consent trigger to body_measurements, progress_photo_sessions and progress_photos (" + got + ")\n";
  } finally { asPg(["dropdb", NDB]); }
  // the one-time cleanup: a date with no photo older than an hour goes; a newer one and a date with a photo stay
  const CDB = DB + "_phc";
  asPg(["createdb", CDB]);
  try {
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", CDB], shapes.production() + `
      insert into auth.users (id, email, email_confirmed_at) values ('a1000000-0000-0000-0000-000000000001', 'a@example.test', now());
      insert into progress_photo_sessions (id, user_id, taken_on, created_at) values
        ('5e550000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', '2026-01-01', now() - interval '2 hours'),
        ('5e550000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '2026-01-02', now() - interval '10 minutes'),
        ('5e550000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', '2026-01-03', now() - interval '30 days');
      insert into progress_photos (user_id, session_id, angle, path, thumb_path, source) values
        ('a1000000-0000-0000-0000-000000000001', '5e550000-0000-0000-0000-000000000003', 'front', 'a1000000-0000-0000-0000-000000000001/1.jpg', 'a1000000-0000-0000-0000-000000000001/1_t.jpg', 'upload');` + PH);
    const left = asPg(["psql", "-tAX", CDB, "-c", "select string_agg(taken_on::text, ',' order by taken_on) from progress_photo_sessions"]).trim();
    out += (left === "2026-01-02,2026-01-03" ? "t" : "f") + "|photos: the migration's one-time cleanup removes dates with no photo older than an hour, and keeps newer ones and dates with photos (" + left + ")\n";
  } finally { asPg(["dropdb", CDB]); }
  // XP rewards: the main site's account tables in the same project, accounts from before the rewards part, then it twice
  const RDB = DB + "_xr";
  asPg(["createdb", RDB]);
  try {
    out += asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", RDB], before(XP_REWARDS) + CONSENT + read("tests/habits/xp2.pre.sql") + part(XP_REWARDS) + part(XP_REWARDS) + read("tests/habits/xp2.test.sql"));
  } finally { asPg(["dropdb", RDB]); }
  out += habitsAccessCases();
  out += rulesCases();
  out += lifetimeCases();
  out += opsCases();
  out += opsCronCases();
  out += schedulerCases();
  out += searchPathCase();
  out += upgradeCase();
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
// Photos, two connections (F7): connection 1 saves a new date and angle and holds its transaction open; connection 2
// saves the same date and angle without p_replace and has to wait (the per-account lock in the date guard); connection
// 1 commits; connection 2 ends with photo_exists, and exactly one photo exists, connection 1's.
(function photoRace() {
  const db4 = DB + "_prace";
  const U = "a1000000-0000-0000-0000-000000000001";
  asPg(["createdb", db4]);
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db4], shapes.production() + CONSENT + `insert into auth.users (id, email, email_confirmed_at) values ('${U}', 'a@example.test', now()); select t_consent('${U}');`);
  const { spawn } = require("child_process");
  const run = (sql) => new Promise((res) => {
    const root0 = process.getuid && process.getuid() === 0;
    const p = root0 ? spawn("su", ["postgres", "-c", "psql -q -X -v ON_ERROR_STOP=1 " + db4]) : spawn("psql", ["-q", "-X", "-v", "ON_ERROR_STOP=1", db4]);
    let err = ""; p.stderr.on("data", (d) => (err += d)); p.stdout.on("data", () => {});
    p.on("close", (code) => res({ code, err }));
    p.stdin.end(sql);
  });
  // polls without blocking the event loop (the two psql connections are fed through it)
  const q1Async = (sql) => new Promise((res) => {
    const root0 = process.getuid && process.getuid() === 0;
    const args = ["psql", "-tAX", db4, "-c", sql];
    const p = root0 ? spawn("su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]) : spawn(args[0], args.slice(1));
    let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", () => {});
    p.on("close", () => res(o.trim()));
  });
  const until = async (sql, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if ((await q1Async(sql)) === "1") return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const as = `set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);\n`;
  const save = (name) => `select save_progress_photo('2026-11-20', 'front', '${U}/${name}.jpg', '${U}/${name}_t.jpg', 9, 9, 'upload', null);\n`;
  global.__photoRace = (async () => {
    const c1 = run(as + "begin;\n" + save("conn1") + "select pg_sleep(3);\ncommit;\n");
    const holding = await until(`select count(*) from pg_stat_activity where datname = '${db4}' and pid <> pg_backend_pid() and query like '%pg_sleep(3)%' and state = 'active'`, 10000);
    const c2 = run(as + save("conn2"));
    const waited = await until(`select count(*) from pg_stat_activity where datname = '${db4}' and pid <> pg_backend_pid() and query like '%conn2.jpg%' and wait_event_type = 'Lock'`, 2500);
    const [r1, r2] = await Promise.all([c1, c2]);
    const rows = asPg(["psql", "-tAX", db4, "-c", "select (select count(*) from progress_photos) || '|' || (select count(*) from progress_photo_sessions) || '|' || (select min(path) from progress_photos)"]).trim();
    asPg(["dropdb", db4]);
    return { holding, waited, r1, r2, rows, U };
  })();
})();
// Photos, two connections at the date limit (F5): the limit is 2 and the account has 1 date. Connection 1 adds a
// 2nd date and holds its transaction open; connection 2 adds a 3rd date and has to wait for the per-account lock in
// the date guard; connection 1 commits; connection 2 then counts 2 dates and ends with photo_session_limit. Without
// the lock both would count 1 and the account would end with 3 dates, over its limit.
(function photoLimitRace() {
  const db5 = DB + "_plimit";
  const U = "a1000000-0000-0000-0000-000000000001";
  asPg(["createdb", db5]);
  asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", db5], shapes.production() + CONSENT + `insert into auth.users (id, email, email_confirmed_at) values ('${U}', 'a@example.test', now()); select t_consent('${U}');
    update public.photo_limits set sessions = 2;
    insert into public.progress_photo_sessions (user_id, taken_on) values ('${U}', '2026-11-01');`);
  const { spawn } = require("child_process");
  const root0 = process.getuid && process.getuid() === 0;
  const run = (sql) => new Promise((res) => {
    const p = root0 ? spawn("su", ["postgres", "-c", "psql -q -X -v ON_ERROR_STOP=1 " + db5]) : spawn("psql", ["-q", "-X", "-v", "ON_ERROR_STOP=1", db5]);
    let err = ""; p.stderr.on("data", (d) => (err += d)); p.stdout.on("data", () => {});
    p.on("close", (code) => res({ code, err }));
    p.stdin.end(sql);
  });
  const q1Async = (sql) => new Promise((res) => {
    const args = ["psql", "-tAX", db5, "-c", sql];
    const p = root0 ? spawn("su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]) : spawn(args[0], args.slice(1));
    let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", () => {});
    p.on("close", () => res(o.trim()));
  });
  const until = async (sql, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if ((await q1Async(sql)) === "1") return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const as = `set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);\n`;
  global.__photoLimitRace = (async () => {
    const c1 = run(as + "begin;\ninsert into progress_photo_sessions (taken_on) values ('2026-11-02');\nselect pg_sleep(3);\ncommit;\n");
    const holding = await until(`select count(*) from pg_stat_activity where datname = '${db5}' and pid <> pg_backend_pid() and query like '%pg_sleep(3)%' and state = 'active'`, 10000);
    const c2 = run(as + "insert into progress_photo_sessions (taken_on) values ('2026-11-03');\n");
    const waited = await until(`select count(*) from pg_stat_activity where datname = '${db5}' and pid <> pg_backend_pid() and query like '%2026-11-03%' and wait_event_type = 'Lock'`, 2500);
    const [r1, r2] = await Promise.all([c1, c2]);
    const rows = asPg(["psql", "-tAX", db5, "-c", "select string_agg(taken_on::text, ',' order by taken_on) from progress_photo_sessions"]).trim();
    asPg(["dropdb", db5]);
    return { holding, waited, r1, r2, rows };
  })();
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
  return global.__photoRace;
}).then(({ holding, waited, r1, r2, rows, U }) => {
  const ok = holding && waited && r1.code === 0 && r2.code !== 0 && /photo_exists/.test(r2.err) && rows === `1|1|${U}/conn1.jpg`;
  if (ok) pass++; else fail++;
  console.log((ok ? "  ok   " : "  FAIL ") + `photos race, two connections: the second save of the same date and angle waits for the first, then ends with photo_exists; one photo, the first one's (${rows})`
    + (ok ? "" : ` [holding ${holding}, waited ${waited}, conn1 ${r1.code} ${r1.err.split("\n")[0]}, conn2 ${r2.code} ${r2.err.replace(/\s+/g, " ").slice(0, 200)}]`));
  return global.__photoLimitRace;
}).then(({ holding, waited, r1, r2, rows }) => {
  const ok = holding && waited && r1.code === 0 && r2.code !== 0 && /photo_session_limit/.test(r2.err) && rows === "2026-11-01,2026-11-02";
  if (ok) pass++; else fail++;
  console.log((ok ? "  ok   " : "  FAIL ") + `photos limit race, two connections: a new date added while another new date is uncommitted waits for it, then is refused with photo_session_limit; the account keeps 2 dates, its limit (${rows})`
    + (ok ? "" : ` [holding ${holding}, waited ${waited}, conn1 ${r1.code} ${r1.err.split("\n")[0]}, conn2 ${r2.code} ${r2.err.replace(/\s+/g, " ").slice(0, 200)}]`));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
});
