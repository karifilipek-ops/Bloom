// The production migrations (supabase/migrations) and the production check (supabase/ops/verify_production.sql) on
// throwaway LOCAL Postgres databases (never a Supabase project). Database names end in this process id; the shared
// Postgres server is never stopped or restarted.
//   (1)  stub (tests/habits/supabase-stub.sql: no cron, no net) + every migration in version order, then all again:
//        the second run succeeds and changes nothing (schema dump identical)
//   (2)  the normalised production schema snapshot tests/fixtures/prod-schema.sql: its lint, a restore with
//        ON_ERROR_STOP on a fresh stub, then the migrations on top. PENDING (listed by name, not a pass) until the
//        file is committed (Tony's dump, normalised by tools/normalize-prod-schema.mjs)
//   (3)  marked 'production': setup-all.sql and every staging overlay file refuse with STAGING ONLY, schema unchanged
//   (4)  verify_production.sql: its non-platform rows equal verify_production.ci.expected; its row list equals
//        verify_production.platform.expected; it can't write; deliberate faults turn the matching rows red; with a
//        cron stand-in and supabase/ops/ops_cron_enable.sql the cron and marker rows turn ok
//   (5)  RLS: two signed-in users each read only their own rows in every table (storage objects too), anon reads
//        nothing; with habit_config mode 'everyone' the Habits tables follow the same rule, with mode 'off' they read 0
//   (6)  the staging build (`node tools/build-staging-setup.mjs --list`) on a database marked 'staging': the invite
//        allowlist is_member_id/is_member, an uninvited account refused, habit_config mode 'testers', verify (staging)
//   (6b) every consent health table carries the consent trigger, in both builds (X6's consent migration)
//   (7)  upgrade of the existing staging project: stub + tests/fixtures/staging-993ecb1.sql + seeded rows in every
//        user table, the marker, today's setup-all.sql: row counts unchanged, verify (staging) ok, policies as specified
// Run: node tests/migrations.test.js (skips without a local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a missing
// Postgres fails with "FAIL: Postgres required").
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const shapes = require("./lib/schema-shapes.js");
const { read, root } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const pending = [];
const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql, extra = []) => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", ...extra, db], "set client_min_messages = warning;\n" + sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", "-v", "ON_ERROR_STOP=1", db, "-c", sql]).trim();
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String(e.stderr || e.message) || "error"; } };
const firstErr = (e) => (e.split("\n").find((l) => /ERROR/.test(l)) || e.split("\n")[0]).slice(0, 300);
// schema-only dump for "nothing changed" (pg_dump 16.10+ adds a random \restrict key per run)
const dump = (db, data = false) => asPg(["pg_dump", ...(data ? [] : ["--schema-only"]), "--no-owner", db]).split("\n").filter((l) => !/^\\(un)?restrict /.test(l) && !/^--/.test(l)).join("\n");
const sortedDump = (db) => dump(db).split("\n").sort().join("\n");
const DBS = [];
const fresh = (name) => { const db = "bm_migrations_" + name + "_" + process.pid; try { asPg(["dropdb", "--if-exists", db]); } catch (e) {} asPg(["createdb", db]); DBS.push(db); return db; };
const drop = (db) => { try { asPg(["dropdb", "--if-exists", db]); } catch (e) {} };
const section = (name, fn) => { console.log(name); try { fn(); } catch (e) { report(false, name + ": error " + firstErr(String(e.stderr || e.message))); } };

const MIGRATIONS = shapes.migrationFiles();
const MIG = shapes.join(MIGRATIONS);
const VERIFY_FILE = "supabase/ops/verify_production.sql";
const VERIFY = read(VERIFY_FILE);
const CI_EXPECTED = read("supabase/ops/verify_production.ci.expected").trim();
const PLATFORM_EXPECTED = read("supabase/ops/verify_production.platform.expected").trim();
// verify_production.sql exactly as the runbook runs it (psql -f ... with -A -t -F '|'), returned as row objects
const verifyRaw = (db, target) => asPg(["psql", "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1", ...(target ? ["-v", "target=" + target] : []), db], VERIFY).split("\n").filter(Boolean);
const verify = (db, target) => verifyRaw(db, target).map((l) => { const [check, platform, ok, ...d] = l.split("|"); return { line: l, check, platform: platform === "t", ok: ok === "t", detail: d.join("|") }; });
const rowOf = (rows, re) => rows.find((r) => re.test(r.check)) || { ok: null, detail: "(row missing)", check: String(re) };
// the consent health-table list, the one constant in the consent migration
const HEALTH = (read("supabase/migrations/20261220000200_consent.sql").match(/health_tables\(\)[\s\S]*?array\[([^\]]*)\]/) || [, ""])[1].match(/'([a-z_]+)'/g).map((s) => s.slice(1, -1));
const healthTriggers = (db) => q1(db, `select coalesce(string_agg(t || ':' || (to_regclass('public.' || t) is not null) || ':' || exists (select 1 from pg_trigger g where g.tgrelid = to_regclass('public.' || t) and g.tgname = 'bm_10_health_consent' and g.tgfoid = 'bm_private.require_health_consent()'::regprocedure and (g.tgtype::int & 23) = 23), ',' order by t), '')
  from unnest(array[${HEALTH.map((t) => `'${t}'`).join(", ")}]) t`).split(",").map((s) => s.split(":"));
const checkHealth = (db, label) => {
  const rows = healthTriggers(db);
  const missing = rows.filter(([, present, trig]) => present === "true" && trig !== "true").map(([t]) => t);
  const absent = rows.filter(([, present]) => present !== "true").map(([t]) => t);
  report(HEALTH.length >= 7 && !missing.length, `(6b) ${label}: every health table present (${rows.length - absent.length} of ${HEALTH.length}) carries bm_10_health_consent, before insert or update, for each row` + (missing.length ? " (without: " + missing.join(", ") + ")" : ""));
  report(!absent.length, `(6b) ${label}: all ${HEALTH.length} health tables exist` + (absent.length ? " (absent: " + absent.join(", ") + ")" : ""));
};

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
// rows for two users in every user table: works on today's schema and on the frozen 993ecb1 staging schema (as the
// database owner, with no JWT, so RLS and the consent trigger let it through, like the SQL editor)
const SEED = `
insert into storage.buckets (id, name) values ('progress-photos', 'progress-photos') on conflict (id) do nothing;
insert into auth.users (id, email, email_confirmed_at) values ('${A}', 'a@seed.test', now()), ('${B}', 'b@seed.test', now());
do $seed$
declare u uuid; h uuid; s uuid; i int := 0; d date := current_date - 2; mon date := date_trunc('week', current_date)::date;
begin
  foreach u in array array['${A}', '${B}']::uuid[] loop
    i := i + 1; h := gen_random_uuid(); s := gen_random_uuid();
    if to_regclass('public.health_consents') is not null then execute 'insert into public.health_consents (user_id, version) values ($1, ''seed'')' using u; end if;
    if to_regclass('public.photo_consents') is not null then execute 'insert into public.photo_consents (user_id, version) values ($1, ''seed'')' using u; end if;
    insert into public.habit_testers (user_id) values (u);
    insert into public.profiles (user_id, display_name) values (u, 'Seed ' || i);
    insert into public.saved_results (user_id, calculator, client_id) values (u, 'tdee', gen_random_uuid());
    insert into public.weight_log (user_id, logged_on, weight, unit) values (u, d, 80 + i, 'kg');
    insert into public.body_measurements (user_id, kind, measured_on, value, unit) values (u, 'waist', d, 80, 'cm');
    insert into public.progress_photo_sessions (id, user_id, taken_on) values (s, u, d);
    insert into public.progress_photos (user_id, session_id, angle, path, thumb_path, source) values (u, s, 'front', u || '/a.jpg', u || '/a_t.jpg', 'camera');
    insert into storage.objects (bucket_id, name, owner) values ('progress-photos', u || '/a.jpg', u), ('progress-photos', u || '/a_t.jpg', u);
    insert into public.habit_settings (user_id, time_zone) values (u, 'UTC');
    insert into public.habits (id, user_id, name, kind, cadence, start_date) values (h, u, 'Walk', 'binary', 'daily', d - 7);
    insert into public.habit_revisions (habit_id, user_id, effective_from, target, days) values (h, u, d - 7, 1, 127);
    insert into public.habit_entries (habit_id, user_id, local_date, value) values (h, u, d, 1);
    insert into public.habit_week_pauses (habit_id, user_id, week_start) values (h, u, mon - 7);
    insert into public.habit_receipts (request_id, user_id, result) values (gen_random_uuid(), u, '{}');
    insert into public.habit_devices (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret) values (u, gen_random_uuid(), 'https://push.example.test/' || i, md5(i::text), 'p', 'a');
    insert into public.habit_dispatch (kind, user_id, habit_id, due_at, expires_at) values ('test', u, h, now(), now() + interval '1 hour');
    insert into public.habit_xp_accounts (user_id, xp_from) values (u, current_date - 30) on conflict do nothing;
    if not exists (select 1 from public.habit_xp_awards where user_id = u) then insert into public.habit_xp_awards (user_id, habit_id, local_date, xp, policy) values (u, h, d, 10, 1); end if;
    if not exists (select 1 from public.habit_xp_weeks where user_id = u) then insert into public.habit_xp_weeks (user_id, week_start, target, bonus, policy) values (u, mon - 7, 1, 5, 1); end if;
    if not exists (select 1 from public.habit_xp_rewards where user_id = u) then insert into public.habit_xp_rewards (user_id, kind, period, local_date, base, xp, policy) values (u, 'profile', 'once', null, 5, 5, 1); end if;
    if to_regclass('public.habit_rate_hits') is not null then execute 'insert into public.habit_rate_hits (user_id, bucket) values ($1, ''seed'')' using u; end if;
  end loop;
end $seed$;
`;
// every public table and the count of rows per table (from the catalog, so new tables show up)
const counts = (db) => {
  const out = q1(db, `select coalesce(string_agg(t || '=' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', t), false, true, '')))[1]::text, ',' order by t collate "C"), '')
    from (select relname::text t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')) x`);
  return Object.fromEntries(out.split(",").filter(Boolean).map((kv) => kv.split("=")).map(([k, v]) => [k, +v]));
};
// tables with a user_id column, and whether every seeded user has a row in each
const userTables = (db) => q1(db, `select coalesce(string_agg(c.relname, ',' order by c.relname collate "C"), '') from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`).split(",").filter(Boolean);
const unseeded = (db) => userTables(db).filter((t) => q1(db, `select count(distinct user_id) from public."${t}" where user_id in ('${A}', '${B}')`) !== "2");

// ================= (1) the migrations on the cron-free stub, twice =================
const P1 = fresh("p1");
section("(1) migrations on the stub, twice", () => {
  report(MIGRATIONS.length >= 16, `${MIGRATIONS.length} migration files, in version order`);
  report(!/schema\s+(if\s+not\s+exists\s+)?cron\b|cron\.job/i.test(shapes.stub()), "the stub has no cron schema (the migrations must not need pg_cron or pg_net)");
  const e1 = errOf(() => psql(P1, shapes.stub() + MIG));
  report(!e1, "(1) the stub plus every migration applies with ON_ERROR_STOP" + (e1 ? ": " + firstErr(e1) : ""));
  const d1 = sortedDump(P1);
  const e2 = errOf(() => psql(P1, MIG));
  report(!e2 && sortedDump(P1) === d1, "(1) every migration applied again succeeds and the schema dump is identical (idempotent)" + (e2 ? ": " + firstErr(e2) : ""));
  const memberPol = q1(P1, "select coalesce(string_agg(schemaname || '.' || tablename || ' ' || policyname, ', '), '') from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~ '(is_member\\(|habit_testers|member_invites)'");
  report(memberPol === "", "(1) production build: no policy calls is_member() or names habit_testers or member_invites" + (memberPol ? " (" + memberPol + ")" : ""));
  checkHealth(P1, "production-only build");
  const staged = q1(P1, "select coalesce(string_agg(x, ','), '') from (select 'member_invites' x where to_regclass('public.member_invites') is not null union all select proname from pg_proc where proname in ('member_me', 'member_access_status', 'member_invite', 'member_revoke') union all select 'marker row' where exists (select 1 from bm_private.environment)) s");
  report(staged === "", "(1) production build: no staging-only object and no marker row (the marker is a runbook step)" + (staged ? " (" + staged + ")" : ""));
});

// ================= (1b) the rehearsal access check (supabase/ops/rehearsal_access_check.sql, run by tools/rehearse.sh) =================
section("(1b) rehearsal access check", () => {
  const out = errOf(() => { const o = asPg(["psql", "-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", P1], read("supabase/ops/rehearsal_access_check.sql")); if (!/^ACCESS CHECK OK$/m.test(o)) throw new Error("no OK line: " + o); });
  report(!out, "(1b) the access check passes on the production build (anon denied, own rows only, Track A switches)" + (out ? ": " + firstErr(out) : ""));
  report(q1(P1, "select count(*) from auth.users where email like 'rehearsal-%@example.invalid'") === "0", "(1b) the access check leaves no account behind (it rolls back)");
  const L = fresh("p1b"); psql(L, shapes.stub() + MIG + "\ngrant select on public.weight_log to anon;\n");
  const leak = errOf(() => asPg(["psql", "-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", L], read("supabase/ops/rehearsal_access_check.sql")));
  report(/ACCESS CHECK FAILED: anon has a privilege on public\.weight_log/.test(leak), "(1b) the access check fails on a planted anon grant");
  drop(L);
});

// ================= (2) the normalised production schema snapshot =================
section("(2) production schema snapshot", () => {
  const FIX = "tests/fixtures/prod-schema.sql";
  if (!fs.existsSync(path.join(root, FIX))) {
    pending.push("(2) prod-schema restore");
    console.log(`  PENDING (2) ${FIX} is not committed yet (Tony's S17 dump, normalised with tools/normalize-prod-schema.mjs): its lint, restore and migrations-on-top did NOT run`);
    return;
  }
  const text = read(FIX);
  const bad = [[/^CREATE SCHEMA public;/m, "CREATE SCHEMA public;"], [/^COMMENT ON SCHEMA public/m, "COMMENT ON SCHEMA public"], [/^\\(un)?restrict\b/m, "\\restrict or \\unrestrict"],
    [/^(INSERT INTO|COPY) /m, "INSERT or COPY (data)"], [/^CREATE SCHEMA (IF NOT EXISTS )?(auth|storage)\b/m, "CREATE SCHEMA auth/storage"]].filter(([re]) => re.test(text)).map(([, n]) => n);
  report(!bad.length, "(2) the fixture lint: no " + "CREATE SCHEMA public;, COMMENT ON SCHEMA public, \\restrict/\\unrestrict, data or auth/storage schema line" + (bad.length ? " (found: " + bad.join(", ") + ")" : ""));
  const P2 = fresh("p2");
  psql(P2, shapes.stub());
  // production runs Postgres 17: on 17 the file is restored exactly as it is; an older server doesn't know these two words
  const v17 = Number(q1(P2, "show server_version_num")) >= 170000;
  const forServer = v17 ? text : text.replace(/^SET transaction_timeout = 0;\n/m, "").replace(/,MAINTAIN\b/g, "");
  const e1 = errOf(() => asPg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", P2], forServer));
  report(!e1, "(2) psql -v ON_ERROR_STOP=1 restores the fixture on a fresh stub with exit 0" + (e1 ? ": " + firstErr(e1) : ""));
  const e2 = e1 ? "skipped: the restore failed" : errOf(() => psql(P2, MIG));
  report(!e2, "(2) every migration applies on top of the restored production schema" + (e2 ? ": " + firstErr(e2) : ""));
  drop(P2);
});

// ================= (3) marked 'production': every staging file refuses and changes nothing =================
section("(3) staging files refuse a database marked production", () => {
  const P3 = fresh("p3");
  psql(P3, shapes.production() + "\ninsert into bm_private.environment values (true, 'production');");
  const d0 = dump(P3);
  const files = ["supabase/staging/setup-all.sql", ...fs.readdirSync(path.join(root, "supabase/staging/overlay")).filter((f) => f.endsWith(".sql")).sort().map((f) => "supabase/staging/overlay/" + f)];
  report(files.length >= 4, `(3) ${files.length} files: setup-all.sql and every overlay file`);
  for (const f of files) {
    const e = errOf(() => psql(P3, read(f)));
    report(/STAGING ONLY/.test(e) && dump(P3) === d0, `(3) ${f} raises STAGING ONLY and pg_dump --schema-only is identical before and after` + (/STAGING ONLY/.test(e) ? "" : " (" + (e ? firstErr(e) : "it ran") + ")"));
  }
  drop(P3);
});

// ================= (4) verify_production.sql =================
section("(4) verify_production.sql on the production-only build", () => {
  // the SQL with comments removed and every string ('...', E'...', $tag$...$tag$) and quoted identifier emptied
  const code = (() => {
    let out = "", i = 0;
    while (i < VERIFY.length) {
      const rest = VERIFY.slice(i), dollar = /^\$([A-Za-z_]\w*)?\$/.exec(rest);
      if (rest.startsWith("--")) { const e = VERIFY.indexOf("\n", i); i = e < 0 ? VERIFY.length : e; }
      else if (dollar) { const e = VERIFY.indexOf(dollar[0], i + dollar[0].length); out += "''"; i = e < 0 ? VERIFY.length : e + dollar[0].length; }
      else if (rest[0] === "'" || rest[0] === '"') { const q = rest[0]; let j = i + 1; while (j < VERIFY.length && !(VERIFY[j] === q && VERIFY[j + 1] !== q)) j += VERIFY[j] === q ? 2 : 1; out += q === "'" ? "''" : '""'; i = j + 1; }
      else { out += VERIFY[i]; i++; }
    }
    return out;
  })();
  const statements = code.split("\n").filter((l) => !/^\s*\\/.test(l)).join("\n").split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  report(/^begin transaction read only$/i.test(statements[0]) && /^rollback$/i.test(statements[statements.length - 1]), "(4) the file is one read-only transaction, rolled back (" + statements.length + " statements)");
  report(statements.length === 5 && statements.slice(1, 3).every((s) => /^set local /i.test(s)) && /^with /i.test(statements[3]), "(4) in between: two set local and one select (one result set)");
  const writeWord = code.match(/\b(insert|update|delete|merge|create|drop|alter|grant|revoke|truncate|copy|commit|vacuum|call|do|lock|refresh|(?:next|set)val|set_config|dblink)\b/i);
  report(!writeWord, "(4) no statement or function that writes appears outside comments and strings" + (writeWord ? " (found '" + writeWord[1] + "')" : ""));
  const sync = (() => { try { execFileSync(process.execPath, [path.join(root, "tools/sync-verify-allowlist.mjs"), "--check"], { encoding: "utf8", stdio: "pipe" }); return ""; } catch (e) { return (String(e.stdout || "") + String(e.stderr || "")).trim() || "error"; } })();
  report(!sync, "(4) the allowlist in the file is generated from the Habits closing grants block (tools/sync-verify-allowlist.mjs --check)" + (sync ? ": " + sync.split("\n").join(" | ") : ""));
  const lists = JSON.parse(execFileSync(process.execPath, [path.join(root, "tools/sync-verify-allowlist.mjs"), "--json"], { encoding: "utf8" }));
  // drift: the lists and bodies as verify_production.sql holds them, parsed out of the file HERE (not by the tool),
  // against what the tool generates from the sources (--json): a block edited by hand, or a source changed without
  // regenerating, differs
  const fileBlocks = (text) => {
    const block = (name) => { const m = new RegExp("^-- BEGIN " + name + "\\n([\\s\\S]*?)^-- END " + name + "$", "m").exec(text); return m ? m[1] : null; };
    const lines = (b) => b == null ? null : b.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
    const bodies = {};
    for (const m of (block("is_member_id_bodies") || "").matchAll(/\('(\w+)', \$is_member_id_body\$([\s\S]*?)\$is_member_id_body\$\)/g)) bodies[m[1]] = m[2];
    return { client_functions: lines(block("client_functions")), anon_functions: lines(block("anon_functions")), staging_functions: lines(block("staging_functions")), bodies };
  };
  const drift = (fb) => ["client_functions", "anon_functions", "staging_functions"].filter((k) => JSON.stringify(fb[k]) !== JSON.stringify(lists.blocks[k]))
    .concat(["production", "staging"].filter((t) => fb.bodies[t] !== lists.bodies[t]).map((t) => "is_member_id body (" + t + ")"));
  const fb0 = fileBlocks(VERIFY), d0 = drift(fb0);
  report(lists.blocks.client_functions.length >= 20 && !d0.length, `(4) the lists parsed out of verify_production.sql equal tools/sync-verify-allowlist.mjs --json: client_functions (${(fb0.client_functions || []).length}), anon_functions (${(fb0.anon_functions || []).length}), staging_functions (${(fb0.staging_functions || []).length}), both is_member_id bodies` + (d0.length ? " (differ: " + d0.join(", ") + ")" : ""));
  report(JSON.stringify(fb0.anon_functions) === JSON.stringify(["public.habit_status()"]), "(4) decision: the anon list in the file is exactly public.habit_status() (" + JSON.stringify(fb0.anon_functions) + ")");
  report(lists.client.every((f) => (fb0.client_functions || []).includes(f)) && lists.other.every((f) => (fb0.client_functions || []).includes(f)) && (fb0.client_functions || []).length === new Set(lists.client.concat(lists.other)).size,
    `(4) the file's client_functions block is the Habits client list (${lists.client.length}) plus the other authenticated grants (${lists.other.length}), nothing else`);
  // and the drift check is not vacuous: a copy with a signature dropped from each list and the production body changed
  const mutated = VERIFY.replace(/(^-- BEGIN client_functions\n)[^\n]*\n/m, "$1").replace(/(^-- BEGIN anon_functions\n)[^\n]*\n/m, "$1")
    .replace(/(^-- BEGIN staging_functions\n)[^\n]*\n/m, "$1").replace("exists (select 1 from auth.users where id = p_user)", "true");
  const d1 = drift(fileBlocks(mutated));
  report(d1.join(",") === "client_functions,anon_functions,staging_functions,is_member_id body (production)", "(4) a copy of the file with each block edited by hand is reported as drift (" + d1.join(", ") + ")");

  const rows = verify(P1);
  const nonPlatform = rows.filter((r) => !r.platform).map((r) => r.line.split("|").slice(0, 3).join("|")).join("\n");
  report(nonPlatform === CI_EXPECTED, `(4) the ${rows.filter((r) => !r.platform).length} non-platform rows equal supabase/ops/verify_production.ci.expected` + (nonPlatform === CI_EXPECTED ? "" : "\n--- expected\n" + CI_EXPECTED + "\n--- actual\n" + nonPlatform));
  report(rows.filter((r) => !r.platform).every((r) => r.ok), "(4) every non-platform row is ok on the production-only build" + rows.filter((r) => !r.platform && !r.ok).map((r) => "; " + r.check + ": " + r.detail).join(""));
  const shape = rows.map((r) => r.check + "|" + (r.platform ? "t" : "f") + "|t").join("\n");
  report(shape === PLATFORM_EXPECTED, `(4) the file's ${rows.length} rows (check, platform) equal supabase/ops/verify_production.platform.expected, where every row reads ok = t` + (shape === PLATFORM_EXPECTED ? "" : "\n--- expected\n" + PLATFORM_EXPECTED + "\n--- actual\n" + shape));
  report(PLATFORM_EXPECTED.split("\n").every((l) => /\|t$/.test(l)) && CI_EXPECTED.split("\n").every((l) => /^[^|]+\|f\|t$/.test(l)), "(4) both expected files expect ok = t on every row");

  // it never writes: schema and data identical after runs, and a write put inside the file is refused
  const before = dump(P1, true);
  verify(P1); verify(P1, "staging");
  report(dump(P1, true) === before, "(4) after three runs (production and staging variants), pg_dump (schema and data) is identical");
  const injected = VERIFY.replace(/\nrollback;\s*$/, "\ninsert into bm_private.environment values (true, 'production');\nrollback;\n");
  const ew = errOf(() => asPg(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", P1], injected));
  report(injected !== VERIFY && /read-only transaction/.test(ew), "(4) an INSERT placed inside the file is refused: read-only transaction");

  // the staging variant on the production build fails exactly the staging expectations
  const st = verify(P1, "staging");
  const stBad = st.filter((r) => !r.platform && !r.ok).map((r) => r.check).sort();
  report(stBad.length >= 5 && stBad.every((c) => /^(members: is_member_id|staging-only|grants: every client_functions entry)/.test(c)), "(4) target=staging on the production build: the staging-only, is_member_id and client-list (member_me) rows fail, nothing else (" + stBad.length + ")");
  const tgt = verify(P1, "nonsense");
  report(rowOf(tgt, /^target$/).ok === false, "(4) an unknown target fails the target row");

  // platform rows: a cron stand-in, the marker and the ops cron script turn them ok (extensions can't exist locally)
  psql(P1, read("tests/lib/cron-stub.sql") + "\ninsert into bm_private.environment values (true, 'production');\n" + read("supabase/ops/ops_cron_enable.sql"));
  let pr = verify(P1);
  const want = [/^cron: habits-cleanup/, /^cron: ops-check/, /^cron: ops-retention/, /^cron: habits-dispatch/, /^marker:/, /^storage: bucket/, /^storage: progress-photos policies/];
  const notOk = want.map((re) => rowOf(pr, re)).filter((r) => !r.ok);
  report(!notOk.length, "(4) platform rows with the cron stand-in, the 'production' marker and ops_cron_enable.sql: cron jobs active, no habits-dispatch while push_enabled is false, marker, bucket and storage policies ok" + notOk.map((r) => "; " + r.check + ": " + r.detail).join(""));
  report(pr.filter((r) => r.platform && !r.ok).every((r) => /^extension:/.test(r.check)), "(4) the only platform rows left failing locally are the three extensions (pg_cron, pg_net, vault exist only on Supabase)");
  psql(P1, "update habit_config set push_enabled = true;");
  report(rowOf(verify(P1), /^cron: habits-dispatch/).ok === false, "(4) push_enabled true without a habits-dispatch job: the habits-dispatch row fails");
  psql(P1, "select cron.schedule('habits-dispatch', '* * * * *', 'select 1');");
  report(rowOf(verify(P1), /^cron: habits-dispatch/).ok === true, "(4) push_enabled true with an active habits-dispatch job: ok");
  psql(P1, "update habit_config set push_enabled = false;");
  report(rowOf(verify(P1), /^cron: habits-dispatch/).ok === false, "(4) push_enabled false with a habits-dispatch job (Track A): the row fails (the job must be absent)");
  psql(P1, "update cron.job set active = false where jobname = 'ops-check'; delete from cron.job where jobname = 'habits-dispatch';");
  report(rowOf(verify(P1), /^cron: ops-check/).ok === false, "(4) an inactive ops-check job fails its row");
  // Storage: no policy on storage.objects may apply to anon or to public (every role)
  report(rowOf(verify(P1), /^storage: no storage\.objects policy applies to anon or public/).ok === true, "(4) storage.objects: no anon or public policy on the production build, the row is ok");
  psql(P1, "create policy t_anon_read on storage.objects for select to anon using (bucket_id = 'progress-photos');");
  report(rowOf(verify(P1), /^storage: no storage\.objects policy applies to anon or public/).ok === false, "(4) a storage.objects policy for anon fails the row");
  psql(P1, "drop policy t_anon_read on storage.objects; create policy t_public_read on storage.objects for select using (bucket_id = 'progress-photos');");
  report(rowOf(verify(P1), /^storage: no storage\.objects policy applies to anon or public/).ok === false, "(4) a storage.objects policy with no TO clause (role public) fails the row");
  psql(P1, "drop policy t_public_read on storage.objects;");

  // deliberate faults, each turning its own row red
  const faults = [
    ["alter table public.weight_log disable row level security", /^rls: every public table/],
    ["create policy t_anon on public.profiles for select to anon using (true)", /^rls: no public policy applies to anon/],
    ["grant select on public.saved_results to anon", /^grants: anon has no table/],
    ["grant select (calculator) on public.saved_results to anon", /^grants: anon has no table/],
    ["grant update (display_name) on public.profiles to anon", /^grants: anon has no table/],
    ["create sequence public.t_fault_seq; grant usage on sequence public.t_fault_seq to anon", /^grants: anon has no table/],
    // a view runs as its owner unless security_invoker is set, so it would read past RLS (default privileges grant it)
    ["create view public.t_view as select user_id, weight from public.weight_log", /^views: /],
    ["create view public.t_view2 with (security_invoker = false) as select user_id from public.saved_results; revoke all on public.t_view2 from anon", /^views: /],
    ["create materialized view public.t_mview as select count(*) as n from public.saved_results", /^views: /],
    ["grant execute on function public.habit_today_for(uuid) to anon", /^grants: anon EXECUTE/],
    ["grant execute on function public.habit_cleanup() to authenticated", /^authenticated can call only the client_functions list$/],
    ["revoke execute on function public.habit_create(jsonb) from authenticated", /^grants: every client_functions entry exists/],
    ["grant execute on function public.ops_health() to authenticated", /^ops entry point: public\.ops_health$/],
    ["alter function public.ops_report(text,text,text,integer,text,text,text,text,text,jsonb) reset search_path", /^ops entry point: public\.ops_report$/],
    ["create table public.member_invites (email text primary key); alter table public.member_invites enable row level security", /^staging-only: member_invites/],
    ["create or replace function public.is_member_id(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $f$ select p_user is null -- reads public.member_invites\n$f$", /^members: is_member_id/],
    ["create function public.member_me() returns int language sql as 'select 1'", /^staging-only: helpers/],
    ["create policy \"members only\" on public.profiles as restrictive for all to authenticated using (true)", /^staging-only: restrictive/],
    ["create policy t_hab on public.habits for select to authenticated using (user_id = auth.uid())", /^habits: every Habits policy/],
    // the exact form only: a top-level OR, or a policy without the own-rows test, still names habit_access_ok()
    ["create policy t_or on public.habits for select to authenticated using (user_id = (select auth.uid()) and (select public.habit_access_ok()) or true)", /^habits: every Habits policy/],
    ["create policy t_noown on public.habit_entries for select to authenticated using ((select public.habit_access_ok()))", /^habits: every Habits policy/],
    ["create policy t_anyrole on public.habits for select using (user_id = (select auth.uid()) and (select public.habit_access_ok()))", /^habits: every Habits policy/],
    ["create or replace function public.is_member_id(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $f$ select p_user is not null and exists (select 1 from auth.users where id = p_user) or p_user is null $f$", /^members: is_member_id/],
    ["create policy t_test on public.weight_log for select to authenticated using (exists (select 1 from public.habit_testers))", /^policies: none names/],
    ["grant usage on schema ops to authenticated", /^grants: ops and bm_private/],
    ["drop trigger bm_10_health_consent on public.habits", /^consent:/],
    ["alter function public.delete_my_account() security invoker", /^delete_my_account is security definer/],
    ["insert into habit_config (id, mode) values (false, 'off') on conflict do nothing", /^habits: habit_config has one row/],
  ];
  // is_member_id() with the migration's body in other whitespace keeps its row ok (the comparison normalises whitespace)
  {
    const DBW = fresh("body_ws");
    const body = (read("supabase/migrations/20261220000300_members.sql").match(/function public\.is_member_id\(p_user uuid\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/) || [, ""])[1];
    let r;
    const e = errOf(() => { psql(DBW, "set client_min_messages = error;\n" + shapes.production() + "\ncreate or replace function public.is_member_id(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $f$\n\n   " + body.trim().replace(/ /g, "\n\t ") + "\n$f$;"); r = rowOf(verify(DBW), /^members: is_member_id/); });
    report(!!body.trim() && !e && r.ok === true, "(4) is_member_id() re-created with the migration's body in other whitespace keeps its row ok" + (e ? ": " + firstErr(e) : " (" + r.detail + ")"));
    drop(DBW);
  }
  // a security_invoker view readable by authenticated is allowed (it runs with the caller's RLS)
  {
    const DBV = fresh("view_ok");
    let r;
    const e = errOf(() => { psql(DBV, "set client_min_messages = error;\n" + shapes.production() + "\ncreate view public.t_inv with (security_invoker = true) as select user_id, weight from public.weight_log;"); r = rowOf(verify(DBV), /^views: /); });
    report(!e && r.ok === true, "(4) a security_invoker view readable by authenticated keeps the views row ok" + (e ? ": " + firstErr(e) : " (" + r.check + ": " + r.detail + ")"));
    drop(DBV);
  }
  for (const [sql, re] of faults) {
    const DBF = fresh("f" + faults.findIndex((f) => f[0] === sql));
    let r;
    const e = errOf(() => { psql(DBF, "set client_min_messages = error;\n" + shapes.production() + "\n" + sql + ";"); r = rowOf(verify(DBF), re); });
    if (e && /habit_config/.test(sql)) {  // habit_config allows one row by its key: the fault can't even be made
      report(/violates|duplicate|check constraint/.test(e), "(4) fault: a second habit_config row can't be inserted at all (" + firstErr(e) + ")");
    } else report(!e && r && r.ok === false, `(4) fault '${sql.slice(0, 80)}' turns '${r ? r.check : re}' red` + (e ? ": " + firstErr(e) : r ? " (" + r.detail.slice(0, 160) + ")" : ""));
    drop(DBF);
  }
});

// ================= (5) RLS: own rows only, anon nothing =================
section("(5) RLS on the production-only build", () => {
  const P5 = fresh("p5");
  psql(P5, shapes.production() + "\ninsert into bm_private.environment values (true, 'production');\n" + read("tests/lib/consent-helper.sql") + SEED);
  const miss = unseeded(P5);
  report(!miss.length, `(5) every public table with a user_id column (${userTables(P5).length}) has rows for both users` + (miss.length ? " (not seeded: " + miss.join(", ") + ")" : ""));
  const tables = q1(P5, `select string_agg(c.relname || ':' || exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
      || ':' || has_table_privilege('authenticated', c.oid, 'select') || ':' || has_table_privilege('anon', c.oid, 'select'), ',' order by c.relname collate "C")
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')`).split(",").map((s) => { const [t, uid, au, an] = s.split(":"); return { t, uid: uid === "true", au: au === "true", an: an === "true" }; });
  const seeded = (t, u) => +q1(P5, `select count(*) from public."${t}" where user_id = '${u}'`);
  const asUser = (u, role) => {
    const claims = role === "anon" ? `{"role":"anon"}` : `{"sub":"${u}","role":"authenticated"}`;
    let sql = `begin;\nset local "request.jwt.claims" to '${claims}';\nset local "request.jwt.claim.sub" to '${role === "anon" ? "" : u}';\nset local role ${role};\n`;
    for (const x of tables) {
      if (!(role === "anon" ? x.an : x.au)) continue;
      sql += x.uid ? `select '${x.t}|' || count(*) filter (where user_id = '${u}') || '|' || count(*) filter (where user_id is distinct from '${u}') from public."${x.t}";\n`
        : `select '${x.t}|0|' || count(*) from public."${x.t}";\n`;
    }
    if (q1(P5, `select has_table_privilege('${role}', 'storage.objects', 'select')`) === "t")
      sql += `select 'storage.objects|' || count(*) filter (where (storage.foldername(name))[1] = '${u}') || '|' || count(*) filter (where (storage.foldername(name))[1] is distinct from '${u}') from storage.objects;\n`;
    sql += "rollback;\n";
    const got = {};
    asPg(["psql", "-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", P5], sql).split("\n").filter(Boolean).forEach((l) => { const [t, own, other] = l.split("|"); got[t] = { own: +own, other: +other }; });
    return got;
  };
  const isHabit = (t) => /^habit/.test(t);
  for (const mode of ["off", "everyone"]) {
    psql(P5, `update habit_config set mode = '${mode}';`);
    for (const [u, name] of [[A, "user A"], [B, "user B"]]) {
      const got = asUser(u, "authenticated");
      const others = Object.entries(got).filter(([, v]) => v.other !== 0).map(([t, v]) => t + " " + v.other);
      report(!others.length, `(5) mode ${mode}, ${name}: reads no other account's row in any table it can read (${Object.keys(got).length} tables incl. storage.objects)` + (others.length ? " (other rows in: " + others.join(", ") + ")" : ""));
      const wrongOwn = tables.filter((x) => x.au && x.uid).filter((x) => got[x.t].own !== (isHabit(x.t) && mode === "off" ? 0 : seeded(x.t, u))).map((x) => x.t + " " + got[x.t].own);
      if (got["storage.objects"].own !== 2) wrongOwn.push("storage.objects " + got["storage.objects"].own);
      report(!wrongOwn.length, `(5) mode ${mode}, ${name}: sees exactly its own rows` + (mode === "off" ? " (Habits tables: none, Habits is off)" : " (Habits tables included)") + (wrongOwn.length ? " (wrong: " + wrongOwn.join(", ") + ")" : ""));
    }
    const anon = asUser(A, "anon");
    const anonRows = Object.entries(anon).filter(([, v]) => v.own + v.other !== 0).map(([t]) => t);
    report(!anonRows.length, `(5) mode ${mode}, anon: reads 0 rows from every table (${tables.filter((x) => !x.an).length} of ${tables.length} public tables not even selectable)` + (anonRows.length ? " (reads: " + anonRows.join(", ") + ")" : ""));
  }
  const habitSel = tables.filter((x) => x.au && x.uid && isHabit(x.t)).map((x) => x.t);
  report(habitSel.length >= 6, `(5) the Habits tables a client can read were all covered (${habitSel.join(", ")})`);
  drop(P5);
});

// ================= (6) the staging build =================
section("(6) staging build from --list", () => {
  const S6 = fresh("s6");
  const e = errOf(() => psql(S6, shapes.staging()));
  report(!e, "(6) stub + mark-staging.sql + the files of build-staging-setup --list apply" + (e ? ": " + firstErr(e) : ""));
  const src = q1(S6, "select (select prosrc from pg_proc where oid = 'public.is_member_id(uuid)'::regprocedure) ~ 'member_invites' and (select prosrc from pg_proc where oid = 'public.is_member()'::regprocedure) ~ 'is_member_id\\(auth\\.uid\\(\\)\\)'");
  report(src === "t", "(6) is_member_id() has the invite allowlist body and is_member() calls is_member_id(auth.uid())");
  const rows = verify(S6, "staging").filter((r) => !r.platform);
  report(rows.length > 15 && rows.every((r) => r.ok), "(6) verify_production.sql (target=staging): every non-platform row ok on the staging build" + rows.filter((r) => !r.ok).map((r) => "; " + r.check + ": " + r.detail).join(""));
  const U = "cccccccc-0000-4000-8000-00000000000c", I = "dddddddd-0000-4000-8000-00000000000d";
  psql(S6, read("tests/lib/consent-helper.sql") + `insert into auth.users (id, email, email_confirmed_at) values ('${U}', 'uninvited@seed.test', now()), ('${I}', 'invited@seed.test', now());
insert into public.member_invites (email) values ('invited@seed.test'); select public.t_consent('${U}'), public.t_consent('${I}');
insert into public.profiles (user_id, display_name) values ('${U}', 'Uninvited'), ('${I}', 'Invited');`);
  report(q1(S6, `select public.is_member_id('${U}') || ',' || public.is_member_id('${I}')`) === "false,true", "(6) is_member_id: the uninvited account false, the invited account true");
  const as = (u, sql) => asPg(["psql", "-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", S6], `begin;\nset local "request.jwt.claims" to '{"sub":"${u}","role":"authenticated"}';\nset local "request.jwt.claim.sub" to '${u}';\nset local role authenticated;\n${sql}\ncommit;\n`).trim().split("\n").pop();
  const eIns = errOf(() => as(U, "insert into public.saved_results (user_id, calculator, client_id) values (auth.uid(), 'tdee', gen_random_uuid());"));
  report(/row-level security/.test(eIns), "(6) the uninvited account is refused: saving a result fails with a row-level security error" + (/row-level security/.test(eIns) ? "" : " (" + (eIns ? firstErr(eIns) : "it was saved") + ")"));
  report(as(U, "select count(*) from public.profiles;") === "0" && as(I, "select count(*) from public.profiles;") === "1", "(6) the uninvited account reads 0 rows of its own profile; the invited account reads its own");
  const eOk = errOf(() => as(I, "insert into public.saved_results (user_id, calculator, client_id) values (auth.uid(), 'tdee', gen_random_uuid());"));
  report(!eOk, "(6) the invited account can save a result" + (eOk ? ": " + firstErr(eOk) : ""));
  const mode = q1(S6, "select count(*) || ':' || min(mode) from habit_config");
  report(mode === "1:testers", `(6) habit_config: one row, mode 'testers' (${mode})`);
  checkHealth(S6, "staging build");
  drop(S6);
});

// ================= (7) upgrade of the existing staging project =================
section("(7) upgrade path from the frozen 993ecb1 staging build", () => {
  const U7 = fresh("u7");
  const e0 = errOf(() => psql(U7, shapes.stub() + read("tests/fixtures/staging-993ecb1.sql") + SEED + "\ninsert into public.member_invites (email) values ('a@seed.test');"));
  report(!e0, "(7) stub + tests/fixtures/staging-993ecb1.sql + rows for two users in every user table, an invite and two testers" + (e0 ? ": " + firstErr(e0) : ""));
  const miss = unseeded(U7);
  report(!miss.length && +q1(U7, "select count(*) from public.member_invites") === 1, `(7) before the upgrade, every user table (${userTables(U7).length}) has rows for both users` + (miss.length ? " (not seeded: " + miss.join(", ") + ")" : ""));
  const before = counts(U7);
  const marker = read("tests/lib/mark-staging.sql").replace(/--[^\n]*\n/g, "");
  report(marker.trim().split(";").filter((s) => s.trim()).length === 3, "(7) the marker step is the three statements of supabase/staging/README.md (tests/lib/mark-staging.sql)");
  const e1 = errOf(() => psql(U7, marker + read("supabase/staging/setup-all.sql")));
  report(!e1, "(7) after the marker, today's setup-all.sql applies with ON_ERROR_STOP" + (e1 ? ": " + firstErr(e1) : ""));
  const after = counts(U7);
  const changed = Object.keys(before).filter((t) => before[t] !== after[t]).map((t) => `${t} ${before[t]} -> ${after[t]}`);
  report(!changed.length, `(7) row counts unchanged in all ${Object.keys(before).length} tables that existed before` + (changed.length ? " (" + changed.join(", ") + ")" : ""));
  const rows = verify(U7, "staging").filter((r) => !r.platform);
  report(rows.length > 15 && rows.every((r) => r.ok), "(7) verify_production.sql (target=staging): every non-platform row ok on the upgraded project" + rows.filter((r) => !r.ok).map((r) => "; " + r.check + ": " + r.detail).join(""));
  const named = q1(U7, `select coalesce(string_agg(tablename || ' ' || policyname, ', ' order by tablename, policyname), '') from pg_policies where coalesce(qual,'')||coalesce(with_check,'') ~ '(habit_testers|member_invites|habit_is_tester_id|habit_require_tester|habit_am_i_tester)' and tablename <> 'member_invites'`);
  report(named === "", "(7) the pg_policies query (habit_testers, member_invites or a tester helper) returns only policies on member_invites" + (named ? " (also: " + named + ")" : ""));
  const hab = q1(U7, `select count(*) || ':' || count(*) filter (where coalesce(qual,'')||coalesce(with_check,'') ~ 'habit_access_ok\\(\\)') from pg_policies where schemaname = 'public' and tablename ~ '^habit'`).split(":");
  report(+hab[0] > 0 && hab[0] === hab[1], `(7) every Habits policy (${hab[0]}) goes through habit_access_ok()`);
  const memberTables = ["profiles", "weight_log", "saved_results", "body_measurements", "progress_photo_sessions", "progress_photos", "photo_consents"];
  const noGate = memberTables.filter((t) => q1(U7, `select count(*) from pg_policies where schemaname = 'public' and tablename = '${t}' and permissive = 'RESTRICTIVE' and qual ~ 'is_member\\(\\)' and with_check ~ 'is_member\\(\\)'`) !== "1");
  report(!noGate.length, "(7) every other member-only table carries the overlay's restrictive is_member() policy (" + memberTables.join(", ") + ")" + (noGate.length ? " (without: " + noGate.join(", ") + ")" : ""));
  const access = q1(U7, `select public.habit_access_ok_id('${A}') || ',' || public.is_member_id('${A}') || ',' || public.is_member_id('${B}')`);
  report(access === "true,true,true", `(7) the existing testers keep Habits access and count as members (${access})`);
  drop(U7);
});

// ================= (8) the platform's rls_auto_enable() loses its default EXECUTE grant =================
section("(8) rls_auto_enable() revoke", () => {
  const R8 = fresh("r8");
  // what the platform adds: an event-trigger function in public, created with the default EXECUTE grant to PUBLIC
  psql(R8, shapes.stub() + "\ncreate function public.rls_auto_enable() returns event_trigger language plpgsql as $f$ begin end $f$;");
  const can = () => q1(R8, "select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') || ',' || has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute')");
  report(can() === "true,true", "(8) the stand-in starts with EXECUTE for anon and authenticated (the default grant)");
  const e = errOf(() => psql(R8, MIG));
  report(!e, "(8) every migration applies on top of it" + (e ? ": " + firstErr(e) : ""));
  report(can() === "false,false", `(8) after the migrations anon and authenticated can't execute public.rls_auto_enable() (${can()})`);
  drop(R8);
});

DBS.forEach(drop);
const pendingNote = pending.length ? `, ${pending.length} pending (not passes): ${pending.join("; ")}` : "";
console.log(`\n${pass} passed, ${fail} failed${pendingNote}`);
process.exit(fail || !pass ? 1 : 0);
