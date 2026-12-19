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
      const bad = conflicts.filter((l) => !/: ok$/.test(l) && !(name === "production" && /: absent$/.test(l)));
      out += (conflicts.length === UPSERTS.length && !bad.length && conflicts.some((l) => /^\S+ body_measurements .*: ok$/.test(l)) ? "t" : "f")
        + "|" + name + ": client upserts: every onConflict target in assets/js is a unique key of its table" + (bad.length ? " [" + bad.join("; ") + "]" : "") + "\n";
      out += tag(name, asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], PH_TEST));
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
    asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", NDB], shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => !/_environment\.sql$|_consent\.sql$|_members\.sql$/.test(f))));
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
    const got = asPg(["psql", "-tAX", NDB, "-c", "select string_agg(tgrelid::regclass::text, ',' order by tgrelid::regclass::text) from pg_trigger where tgname = 'bm_10_health_consent'"]).trim();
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
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
});
