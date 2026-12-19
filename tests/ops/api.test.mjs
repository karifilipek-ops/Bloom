// API tests for the ops endpoints (/api/monitor/report, /api/monitor/csp, /api/health) and the dispatch heartbeat,
// against a REAL local Postgres built as the production-only shape (tests/lib/schema-shapes.js: supabase-stub.sql
// then supabase/migrations sorted), plus tests/lib/cron-stub.sql and the marker 'staging'. Every server rpc() goes
// through tests/lib/pgrst-rpc.mjs, which exposes only schema public, as the Supabase projects do.
//   node tests/ops/api.test.mjs   (skips without local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set it fails instead)
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import webpush from "web-push";
import { pgrstRpc } from "../lib/pgrst-rpc.mjs";

const require = createRequire(import.meta.url);
const shapes = require("../lib/schema-shapes.js");
const DB = "bm_ops_api_" + process.pid;
const isRoot = process.getuid && process.getuid() === 0;
const pg = (args, input) => isRoot
  ? execFileSync("su", ["postgres", "-c", args.map((a) => `'${String(a).replace(/'/g, "'\\''")}'`).join(" ")], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] })
  : execFileSync(args[0], args.slice(1), { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
try { pg(["psql", "-tAc", "select 1"]); } catch { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
const psql = (q) => pg(["psql", "-qtAX", "-v", "ON_ERROR_STOP=1", DB], q);
const sql = (q) => psql(q).trim();

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

const SECRET = "sb_secret_test_ops_api_never_public", HEALTH = "ops-health-secret-for-tests-only", DISPATCH = "dispatch-secret-for-tests-only";
const HOST = "habits-staging.example.test";
const vapid = webpush.generateVAPIDKeys();
Object.assign(process.env, {
  SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPABASE_SECRET_KEY: SECRET,
  HABITS_SUPABASE_URL: "https://abc.supabase.co", HABITS_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", HABITS_SUPABASE_SECRET_KEY: SECRET,
  HABITS_ALLOWED_HOSTS: HOST, HABITS_VAPID_PUBLIC_KEY: vapid.publicKey, HABITS_VAPID_PRIVATE_KEY: vapid.privateKey,
  HABITS_VAPID_SUBJECT: "mailto:test@example.test", HABITS_DISPATCH_SECRET: DISPATCH, HABITS_DISPATCH_ENABLED: "",
  OPS_HEALTH_SECRET: HEALTH, VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_SHA: "0123456789abcdef0123"
});
delete process.env.PHOTOS_SUPABASE_URL; delete process.env.PHOTOS_SUPABASE_SECRET_KEY; delete process.env.PHOTOS_SUPABASE_PUBLISHABLE_KEY;

pg(["createdb", DB]);
try {
  // the production shape without the Habits migrations (20261220000500-0900): this suite tests the ops side; Habits'
  // own server parts are tested in tests/habits/api.test.mjs and tests/habits/health.test.mjs
  const noHabits = shapes.stub() + shapes.join(shapes.migrationFiles().filter((f) => !/_habits(_[a-z_]+)?\.sql$/.test(f)));
  psql("set client_min_messages = warning;\n" + noHabits + "\n" + readFileSync(new URL("../lib/cron-stub.sql", import.meta.url), "utf8") +
    "\ninsert into bm_private.environment values (true, 'staging');");

  const opsLib = await import("../../api/_lib/ops.mjs");
  const habitsLib = await import("../../api/_lib/habits.mjs");
  const report = await import("../../api/monitor/report.mjs");
  const csp = await import("../../api/monitor/csp.mjs");
  const health = await import("../../api/health.mjs");
  const dispatch = await import("../../api/habits/dispatch.mjs");
  // Habits' module (api/_lib/habits-health.mjs) is on this branch, but this database has no Habits migrations: the
  // ops cases below run with the module stubbed out, the cases further down plug in their own stand-ins for it, and
  // "the real Habits block" builds a second database with the Habits migrations and uses the real module.
  const loadRealHabitsHealth = health.deps.loadHabitsHealth;   // the real loader, kept for "the real Habits block"
  health.deps.loadHabitsHealth = async () => null;

  const rpc = pgrstRpc({ psql, secret: SECRET });
  const fetchFake = async (url, init) => (await rpc(url, init)) || new Response("not found", { status: 404 });
  opsLib.deps.fetch = fetchFake;
  habitsLib.deps.fetch = fetchFake;
  const bodies = [];
  const keep = async (r) => { const t = await r.clone().text(); bodies.push(t); return r; };
  const call = (fn, args = {}) => fetchFake("https://abc.supabase.co/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: SECRET, "content-type": "application/json" }, body: JSON.stringify(args) });

  console.log("rpc exposure (public only)");
  for (const fn of ["ops_check", "ops_retention", "ops_signals", "try_number"]) {
    const r = await call(fn); const b = await r.json();
    ok(r.status === 404 && b.code === "PGRST202", `rpc('${fn}') is not exposed: 404 PGRST202 (it lives in schema ops)`);
  }
  let r = await call("ops_report", { p_kind: "error", p_message: "rpc check", p_path: "/x/" });
  ok(r.status === 200 && (await r.json()) === "new", "rpc('ops_report') works as service_role");
  r = await call("ops_heartbeat", { p_name: "rpc_check", p_ok: true, p_detail: { a: 1 } });
  ok(r.status === 200 && (await r.json()) === true && sql("select detail->>'a' from ops.heartbeats where name = 'rpc_check'") === "1", "rpc('ops_heartbeat') works and keeps detail");
  r = await call("ops_unauth_hit");
  ok(r.status === 200 && sql("select sum(count) from ops.unauth_hits") === "1", "rpc('ops_unauth_hit') works");
  r = await call("ops_health");
  ok(r.status === 200 && (await r.json()).environment === "staging", "rpc('ops_health') works and reads the marker");
  const anonRpc = pgrstRpc({ psql, secret: SECRET, role: "anon" }), authRpc = pgrstRpc({ psql, secret: SECRET, role: "authenticated" });
  for (const [name, h] of [["anon", anonRpc], ["authenticated", authRpc]]) {
    const statuses = [];
    for (const fn of ["ops_report", "ops_heartbeat", "ops_unauth_hit", "ops_health"]) {
      const args = fn === "ops_report" ? { p_kind: "error", p_message: "x" } : fn === "ops_heartbeat" ? { p_name: "x", p_ok: true } : {};
      statuses.push((await h("https://abc.supabase.co/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: SECRET }, body: JSON.stringify(args) })).status);
    }
    ok(statuses.every((s) => s === 403), `${name} gets permission denied on all four entry points (${statuses.join(",")})`);
  }
  sql("delete from ops.client_errors; delete from ops.error_counts; delete from ops.heartbeats; delete from ops.unauth_hits;");

  console.log("report.mjs");
  const beacon = (body, { origin = "https://www.bodymath.io", type = "application/json", raw, ua = "Mozilla/5.0 Chrome/131.0 Safari/537.36" } = {}) =>
    new Request("https://www.bodymath.io/api/monitor/report", { method: "POST", headers: { ...(origin ? { origin } : {}), "content-type": type, "user-agent": ua }, body: raw !== undefined ? raw : JSON.stringify(body) });
  const valid = { kind: "error", message: "TypeError: x is undefined", source: "https://www.bodymath.io/assets/js/auth.js?v=3", line: 42, path: "/profile/?tab=1#top", area: "profile", signed_in: true, detail: { stage: "load", status: 500 } };
  const rows = () => Number(sql("select count(*) from ops.client_errors"));
  r = await keep(await report.POST(beacon(valid, { origin: "https://evil.example" })));
  ok(r.status === 403 && rows() === 0, "foreign Origin: 403, nothing stored");
  r = await keep(await report.POST(beacon(valid, { origin: null })));
  ok(r.status === 403 && rows() === 0, "no Origin: 403");
  r = await keep(await report.POST(beacon(null, { raw: JSON.stringify({ ...valid, message: "x".repeat(5000) }) })));
  ok(r.status === 413 && rows() === 0, "more than 4 KB: 413");
  r = await keep(await report.POST(beacon(valid, { type: "text/html" })));
  ok(r.status === 415 && rows() === 0, "wrong content type: 415");
  r = await keep(await report.POST(beacon(valid, { type: "application/x-www-form-urlencoded" })));
  ok(r.status === 415, "form content type: 415");
  r = await keep(await report.POST(beacon(valid)));
  ok(r.status === 204 && (await r.text()) === "" && rows() === 1, "valid report: 204, empty body, one row");
  const row = sql("select kind||'|'||message||'|'||source||'|'||line||'|'||path||'|'||area||'|'||release||'|'||env||'|'||ua_family||'|'||count||'|'||(detail->>'stage')||'|'||(detail->>'signed_in') from ops.client_errors");
  ok(row === "error|TypeError: x is undefined|/assets/js/auth.js|42|/profile/|profile|0123456|preview|chrome|1|load|true", "stored scrubbed: same-site source reduced to its path, path without query or hash, release = 7 chars of the commit, env = VERCEL_ENV (" + row + ")");
  r = await report.POST(beacon(valid));
  ok(r.status === 204 && rows() === 1 && sql("select count from ops.client_errors") === "2", "a repeat increments count on the same row");
  r = await report.POST(beacon({ kind: "rejection", message: "mail me@x.com about 123456789 or 1234567", source: "https://cdn.other.example/lib.js?k=1", line: 1, path: "/habits/", area: "habits", signed_in: false }, { type: "text/plain", origin: "https://" + HOST }));
  ok(r.status === 204 && sql("select message || '|' || source || '|' || env from ops.client_errors where kind = 'rejection'") === "mail [email] about [n] or [n]|https://cdn.other.example|preview",
    "text/plain from a HABITS_ALLOWED_HOSTS origin is accepted; emails and long digit runs scrubbed; another site's source kept as its origin only");
  const before = rows();
  for (const bad of [{ ...valid, kind: "evil" }, { ...valid, user_id: "11111111-1111-1111-1111-111111111111" }, { ...valid, detail: { stage: { nested: 1 } } },
    { ...valid, detail: { email: "me@x.com" } }, { ...valid, line: "12" }, { ...valid, signed_in: "yes" }, ["not", "an", "object"]]) {
    r = await keep(await report.POST(beacon(bad)));
    if (r.status !== 204) ok(false, "invalid report answered " + r.status);
  }
  r = await keep(await report.POST(beacon(null, { raw: "{not json" })));
  ok(r.status === 204 && rows() === before, "invalid fields (unknown kind, extra field such as a user id, nested or unknown detail, wrong types) and bad JSON: ignored with 204, nothing stored");
  // The area comes from the cleaned path, never from the browser: an odd or forged client area never drops a report.
  sql("delete from ops.client_errors;");
  for (const area of ["Bad Area", "habits", 42, null]) {
    r = await report.POST(beacon({ ...valid, message: "area check " + String(area), path: "/Profile_X/?q=1", area }));
    if (r.status !== 204) ok(false, "area check answered " + r.status);
  }
  ok(sql("select string_agg(distinct area || '|' || path, ',') || '#' || count(*) from ops.client_errors where message like 'area check %'") === "profile_x|/Profile_X/#4",
    "a beacon from /Profile_X/ is stored with area 'profile_x' whatever area the browser sent ('Bad Area', 'habits', a number, null): 4 rows");
  r = await report.POST(beacon({ ...valid, message: "home check", path: "/", area: "profile" }));
  ok(sql("select area from ops.client_errors where message = 'home check'") === "home", "a beacon from / is stored with area 'home' (client said 'profile')");
  // URL-encoded emails and queries inside a message are scrubbed too.
  r = await report.POST(beacon({ ...valid, message: "Failed /rest/v1/profiles?email=eq.john%40x.com&id=eq.5", detail: { stage: "load /x?e=a%40b.co" } }));
  const scrubbed = sql("select message || '|' || (detail->>'stage') from ops.client_errors where message like 'Failed %'");
  ok(scrubbed === "Failed /rest/v1/profiles|load /x", "'Failed /rest/v1/profiles?email=eq.john%40x.com&id=eq.5' arrives with no email and no query (" + scrubbed + ")");
  ok(!/john|%40|@|email=|id=eq/.test(sql("select string_agg(t::text, ' ') from ops.client_errors t")), "nothing of the encoded email or the query is stored anywhere in the row");
  r = await report.POST(beacon({ ...valid, message: "GET https://abc.supabase.co/rest/v1/x?select=*&email=eq.A%40B.CO failed" }));
  ok(sql("select count(*) from ops.client_errors where message = 'GET https://abc.supabase.co/rest/v1/x failed'") === "1", "an absolute URL in a message keeps no query (encoded email upper-case %40 too)");
  sql("delete from ops.client_errors where message like 'area check %' or message in ('home check') or message like 'Failed %' or message like 'GET %';");
  r = await report.GET(new Request("https://www.bodymath.io/api/monitor/report"));
  ok(r.status === 405, "GET: 405");
  sql("revoke execute on function public.ops_report(text, text, text, integer, text, text, text, text, text, jsonb) from service_role");
  r = await report.POST(beacon({ ...valid, message: "db refuses" }));
  ok(r.status === 204, "a database failure still answers 204");
  sql("grant execute on function public.ops_report(text, text, text, integer, text, text, text, text, text, jsonb) to service_role");

  console.log("csp.mjs");
  sql("delete from ops.client_errors; delete from ops.error_counts;");
  const cspReq = (type, body, raw) => new Request("https://www.bodymath.io/api/monitor/csp", { method: "POST", headers: { "content-type": type, "user-agent": "Mozilla/5.0 Firefox/133.0" }, body: raw !== undefined ? raw : JSON.stringify(body) });
  const chrome = { "csp-report": { "document-uri": "https://www.bodymath.io/tdee-calculator/?weight=80&email=me@x.com", "referrer": "", "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem", "original-policy": "default-src 'self'; script-src 'self'; report-uri /api/monitor/csp", "disposition": "report",
    "blocked-uri": "https://evil.example/x.js?token=123456789", "line-number": 12, "column-number": 3, "source-file": "https://www.bodymath.io/tdee-calculator/", "status-code": 200, "script-sample": "" } };
  r = await keep(await csp.POST(cspReq("application/csp-report", chrome)));
  ok(r.status === 204 && sql("select kind || '|' || message || '|' || path || '|' || area || '|' || coalesce(source, '-') from ops.client_errors") === "csp|script-src-elem https://evil.example|/tdee-calculator/|tdee-calculator|-",
    "Chrome application/csp-report: one kind='csp' row with only the directive and the blocked origin; path without query");
  const reportsJson = [
    { type: "csp-violation", age: 10, url: "https://www.bodymath.io/habits/?x=1", user_agent: "UA", body: { documentURL: "https://www.bodymath.io/habits/?x=1", effectiveDirective: "style-src-elem", blockedURL: "inline", disposition: "report", originalPolicy: "", sample: "body{color:red}", statusCode: 200 } },
    { type: "deprecation", body: { id: "x", message: "y" } }
  ];
  r = await keep(await csp.POST(cspReq("application/reports+json", reportsJson)));
  ok(r.status === 204 && sql("select count(*) from ops.client_errors") === "2" && sql("select message || '|' || path from ops.client_errors where path = '/habits/'") === "style-src-elem inline|/habits/",
    "application/reports+json: the csp-violation becomes one kind='csp' row ('inline'), other report types are ignored");
  r = await keep(await csp.POST(cspReq("application/reports+json", [{ type: "csp-violation", body: { documentURL: "https://www.bodymath.io/", effectiveDirective: "script-src", blockedURL: "eval" } }])));
  ok(sql("select count(*) from ops.client_errors where message = 'script-src eval'") === "1", "blocked eval is stored as 'eval'");
  ok(!/123456789|token|me@x\.com|weight=80|body\{color/.test(sql("select string_agg(t::text, ' ') from ops.client_errors t")), "no query strings, samples or tokens from the reports are stored");
  r = await keep(await csp.POST(cspReq("application/json", chrome)));
  ok(r.status === 415, "other content types: 415");
  r = await keep(await csp.POST(cspReq("application/csp-report", null, JSON.stringify({ "csp-report": { ...chrome["csp-report"], "script-sample": "x".repeat(9000) } }))));
  ok(r.status === 413, "more than 8 KB: 413");
  ok(sql("select sum(csp) from ops.error_counts") === "3" && sql("select coalesce(sum(errors), 0) from ops.error_counts") === "0", "CSP reports count in the csp column, not in the error-spike count");

  console.log("dispatch heartbeat");
  const dreq = (auth) => new Request("https://" + HOST + "/api/habits/dispatch", { method: "POST", headers: { host: HOST, ...(auth ? { authorization: "Bearer " + auth } : {}) } });
  sql("delete from ops.heartbeats; delete from ops.unauth_hits; delete from ops.alerts; insert into ops.alerts (key) values ('existing_alert');");
  const snap = () => sql("select coalesce(string_agg(name || last_ok_at || coalesce(last_fail_at::text,'') || detail::text, ','), '') from ops.heartbeats") + "#" + sql("select string_agg(id || key || coalesce(closed_at::text, ''), ',') from ops.alerts");
  const s0 = snap();
  r = await dispatch.POST(dreq(null));
  ok(r.status === 401 && snap() === s0 && sql("select sum(count) from ops.unauth_hits") === "1", "no secret: 401; ops.heartbeats and ops.alerts unchanged, only ops.unauth_hits increments");
  r = await dispatch.POST(dreq("wrong-secret"));
  ok(r.status === 401 && snap() === s0 && sql("select sum(count) from ops.unauth_hits") === "2", "wrong secret: 401; only ops.unauth_hits increments");
  let b = await (await dispatch.POST(dreq(DISPATCH))).json();
  ok(b.skipped && sql("select (last_ok_at is not null)::text || '|' || (last_fail_at is null)::text || '|' || (detail->>'skipped') from ops.heartbeats where name = 'dispatch'") === "true|true|true", "dispatch switched off (skipped): heartbeat ok recorded");
  ok(sql("select sum(count) from ops.unauth_hits") === "2", "an authorised call does not count as unauthorised");
  process.env.HABITS_DISPATCH_ENABLED = "1";
  sql("update ops.heartbeats set last_ok_at = now() - interval '1 hour' where name = 'dispatch'");
  r = await dispatch.POST(dreq(DISPATCH)); b = await r.json();
  ok(r.status === 502 && b.error === "claim failed", "claim failure (no habit_dispatch_claim in this build: 404 from the fake): 502 claim failed");
  ok(sql("select (last_ok_at < now() - interval '50 minutes')::text || '|' || (last_fail_at > now() - interval '1 minute')::text || '|' || (detail->>'reason') from ops.heartbeats where name = 'dispatch'") === "true|true|claim failed",
    "claim failure: heartbeat records the failure with its reason, last_ok_at unchanged");
  sql("create function public.habit_dispatch_claim(p_limit integer, p_lease_seconds integer) returns setof jsonb language sql as $$ select null::jsonb where false $$; grant execute on function public.habit_dispatch_claim(integer, integer) to service_role;");
  r = await dispatch.POST(dreq(DISPATCH)); b = await r.json();
  ok(r.status === 200 && b.counts && b.counts.claimed === 0, "success (nothing due): 200 with counts");
  ok(sql("select (last_ok_at > now() - interval '1 minute')::text || '|' || (detail->>'claimed') from ops.heartbeats where name = 'dispatch'") === "true|0", "success: heartbeat ok with the counts");
  // Every claimed reminder failed and none was sent: the run counts as a failure (reason send_failures).
  sql(`create or replace function public.habit_dispatch_claim(p_limit integer, p_lease_seconds integer) returns setof jsonb language sql as
       $$ select jsonb_build_object('dispatch_id', 1, 'endpoint', 'not a push endpoint', 'p256dh', 'x', 'auth_secret', 'y') $$;
       update ops.heartbeats set last_ok_at = now() - interval '1 hour', last_fail_at = null where name = 'dispatch';`);
  let rf = await dispatch.POST(dreq(DISPATCH)), bf = await rf.json();
  ok(rf.status === 200 && bf.counts && bf.counts.claimed === 1 && bf.counts.fail === 1 && bf.counts.sent === 0, "all sends failed: dispatch still answers 200 with the counts (" + JSON.stringify(bf.counts) + ")");
  ok(sql("select (last_ok_at < now() - interval '50 minutes')::text || '|' || (last_fail_at > now() - interval '1 minute')::text || '|' || (detail->>'reason') || '|' || (detail->>'fail') from ops.heartbeats where name = 'dispatch'") === "true|true|send_failures|1",
    "claimed > 0, fail > 0 and nothing sent: heartbeat recorded as a failure with reason send_failures, last_ok_at unchanged");
  sql(`create or replace function public.habit_dispatch_claim(p_limit integer, p_lease_seconds integer) returns setof jsonb language sql as $$ select null::jsonb where false $$;`);
  rf = await dispatch.POST(dreq(DISPATCH));
  ok(rf.status === 200 && sql("select (last_ok_at > now() - interval '1 minute')::text from ops.heartbeats where name = 'dispatch'") === "true", "a run with nothing claimed is ok again");
  sql("revoke execute on function public.ops_heartbeat(text, boolean, jsonb) from service_role; revoke execute on function public.ops_unauth_hit() from service_role;");
  const r1 = await dispatch.POST(dreq(DISPATCH)), r2 = await dispatch.POST(dreq(null));
  ok(r1.status === 200 && JSON.stringify(await r1.json()) === JSON.stringify(b) && r2.status === 401, "when the heartbeat calls fail, dispatch answers exactly as before");
  sql("grant execute on function public.ops_heartbeat(text, boolean, jsonb), public.ops_unauth_hit() to service_role;");
  sql("delete from ops.alerts;");

  console.log("health.mjs");
  const hreq = (q = "", auth) => new Request("https://www.bodymath.io/api/health" + q, { headers: auth ? { authorization: "Bearer " + auth } : {} });
  const H = async (q, auth) => { const res = await keep(await health.GET(hreq(q, auth))); return { status: res.status, cc: res.headers.get("cache-control"), body: await res.json() }; };
  let h = await H("");
  ok(h.status === 200 && JSON.stringify(h.body) === '{"ok":true}' && /max-age=30/.test(h.cc), "no bearer: only {ok:true}, 200, Cache-Control max-age=30 (" + JSON.stringify(h.body) + ")");
  h = await H("", "wrong");
  ok(JSON.stringify(h.body) === '{"ok":true}', "a wrong bearer gets the same {ok} only");
  h = await H("", HEALTH);
  ok(h.status === 200 && h.body.ok === true && h.body.environment === "staging" && h.body.projectRef === "abc" && Array.isArray(h.body.reasons) && !h.body.reasons.length && h.cc === "no-store",
    "right bearer: the detail JSON with environment 'staging', projectRef 'abc' at the top level, no-store");
  ok(!("habits" in h.body), "with Habits' module stubbed out (deps.loadHabitsHealth returns nothing): no 'habits' key, no crash");
  // Habits' module, stubbed through the deps hook: its section goes under 'habits', its reasons join the top level.
  const realLoad = health.deps.loadHabitsHealth;
  const habitsStub = (reasons) => async () => ({ habitsHealth: async (cfg) => ({ reasons, habits: { mode: "testers", push_enabled: false, projectRef: new URL(cfg.url).hostname.split(".")[0] } }) });
  ok("client_errors_1h" in h.body && "csp_reports_24h" in h.body && "open_alerts" in h.body && "db_size" in h.body && "scheduler_age_s" in h.body, "detail carries the counts (errors, CSP, alerts, db size, scheduler age)");

  // The digest fixture: a REAL /api/health detail (ops_health() plus what health.mjs adds), with a few errors, CSP
  // reports, one stored object and an open alert. tests/ops/watch.test.js feeds it to the ops-watch digest, so the
  // digest and the function cannot drift apart. UPDATE_FIXTURES=1 rewrites it; otherwise its shape must match.
  {
    const FIXTURE = new URL("./fixtures/ops-health.json", import.meta.url);
    sql(`delete from ops.client_errors; delete from ops.error_counts;
         alter table storage.objects add column if not exists metadata jsonb;   -- the stub has it (F12); photo policies depend on it, so it stays
         insert into storage.buckets (id, name) values ('ops-fixture', 'ops-fixture') on conflict do nothing;
         insert into storage.objects (bucket_id, name, metadata) values ('ops-fixture', 'a/b.jpg', '{"size": 53687091}');
         insert into ops.alerts (key) values ('backlog');`);
    for (let i = 0; i < 3; i++) await call("ops_report", { p_kind: "error", p_message: "TypeError: x is undefined", p_path: "/habits/" });
    await call("ops_report", { p_kind: "rejection", p_message: "Failed to fetch", p_path: "/profile/" });
    for (let i = 0; i < 2; i++) await call("ops_report", { p_kind: "csp", p_message: "script-src-elem https://evil.example", p_path: "/" });
    health.deps.loadHabitsHealth = habitsStub([]);
    const live = (await H("", HEALTH)).body;
    health.deps.loadHabitsHealth = realLoad;
    const raw = await (await call("ops_health")).json();
    sql("delete from storage.objects where bucket_id = 'ops-fixture'; delete from storage.buckets where id = 'ops-fixture'; delete from ops.alerts; delete from ops.client_errors; delete from ops.error_counts;");
    const shape = (o) => JSON.stringify(Object.keys(o).sort());
    if (process.env.UPDATE_FIXTURES === "1") (await import("node:fs")).writeFileSync(FIXTURE, JSON.stringify(live, null, 2) + "\n");
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8"));
    ok(shape(fixture) === shape(live), "the committed digest fixture has exactly the live /api/health detail keys (" + Object.keys(live).sort().join(", ") + ")");
    ok(Object.keys(raw).every((k) => k in fixture), "every key public.ops_health() returns is in the fixture");
    ok(live.top_errors.length === 2 && shape(live.top_errors[0]) === '["count","kind","message","path"]' && live.top_errors[0].count === 3 && live.top_errors[0].message === "TypeError: x is undefined" &&
      fixture.top_errors.length && shape(fixture.top_errors[0]) === shape(live.top_errors[0]), "top_errors: [{count, kind, message, path}] by count, CSP left out (fixture matches)");
    ok(live.csp_by_directive["script-src-elem https://evil.example"] === 2 && shape(fixture.csp_by_directive) === shape(live.csp_by_directive), "csp_by_directive: last 24 h counts by message");
    ok(live.storage_pct === 5 && typeof fixture.storage_pct === "number", "storage_pct: storage bytes as a percent of the plan quota (" + live.storage_pct + ")");
    ok(live.open_alerts.length === 1 && live.open_alerts[0].key === "backlog" && shape(fixture.open_alerts[0] || {}) === shape(live.open_alerts[0]), "open_alerts: [{key, opened_at}]");
    const after = await (await call("ops_health")).json();
    ok(after.storage_pct === 0 && Array.isArray(after.top_errors) && !after.top_errors.length && JSON.stringify(after.csp_by_directive) === "{}", "with nothing stored: storage_pct 0, empty top_errors and csp_by_directive");
    // storage sizes unreadable (no storage.objects table): storage_pct is null, not 0. The table is renamed, not dropped,
    // because the photo migration's storage policies depend on it.
    sql("alter table storage.objects rename to objects_ops_test;");
    let gone; try { gone = await (await call("ops_health")).json(); } finally { sql("alter table storage.objects_ops_test rename to objects;"); }
    ok(gone && gone.storage_pct === null, "storage.objects not readable: storage_pct null");
    // sizes unreadable another way: the table is there but has no metadata column (as in a bare Postgres)
    sql("alter table storage.objects rename column metadata to metadata_hidden;");
    let blind; try { blind = await (await call("ops_health")).json(); } finally { sql("alter table storage.objects rename column metadata_hidden to metadata;"); }
    ok(blind && blind.storage_pct === null, "storage.objects without a metadata column: storage_pct null");
  }
  sql("select cron.schedule('habits-dispatch', '* * * * *', 'select 1'); update ops.heartbeats set last_ok_at = now() - interval '6 minutes' where name = 'dispatch';");
  h = await H("");
  ok(h.status === 503 && JSON.stringify(h.body) === '{"ok":false}', "dispatch heartbeat 6 min old with an active habits-dispatch job: 503 {ok:false}");
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("dispatch_stale"), "the detail says why: dispatch_stale");
  b = await (await dispatch.POST(dreq(DISPATCH))).json();
  h = await H("");
  ok(h.status === 200 && h.body.ok === true, "after a fresh heartbeat (a dispatch run): 200");
  sql("update cron.job set active = false where jobname = 'habits-dispatch'; update ops.heartbeats set last_ok_at = now() - interval '6 minutes';");
  h = await H("");
  ok(h.status === 200, "a stale heartbeat with the dispatch job inactive (push off): still ok");
  sql("delete from cron.job;");
  sql("delete from bm_private.environment;");
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.environment === null && h.body.reasons.includes("environment_unmarked"), "empty marker table: environment null and reason environment_unmarked");
  sql("insert into bm_private.environment values (true, 'staging');");
  process.env.SUPABASE_URL = "not a url"; process.env.HABITS_SUPABASE_URL = "not a url";
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.projectRef === null && h.body.reasons.includes("config"), "project URL 'not a url': projectRef null and reason config");
  process.env.SUPABASE_URL = "https://abc.supabase.co"; process.env.HABITS_SUPABASE_URL = "https://other.supabase.co";
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("config"), "two env names for the URL that disagree: reason config");
  process.env.HABITS_SUPABASE_URL = "https://abc.supabase.co";
  sql(`create table public.habit_dispatch (id bigint generated always as identity primary key, status text, due_at timestamptz, updated_at timestamptz default now(), title text);
       insert into public.habit_dispatch (status, due_at, title) select 'pending', now() - interval '20 minutes', 'Take creatine' from generate_series(1, 300);`);
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("backlog") && h.body.dispatch_backlog === 300, "300 overdue pending reminders: reason backlog (dispatch_backlog 300)");
  sql("drop table public.habit_dispatch;");
  health.deps.loadHabitsHealth = habitsStub(["cleanup", "cleanup_not_scheduled"]);
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("cleanup") && h.body.reasons.includes("cleanup_not_scheduled") && h.body.habits.push_enabled === false && h.body.habits.projectRef === "abc" && h.body.projectRef === "abc",
    "Habits' module, when present: its result under 'habits' (habits.projectRef from the module) and its reasons merged into the top level");
  h = await H("");
  ok(h.status === 503 && JSON.stringify(h.body) === '{"ok":false}', "and without the bearer still only {ok:false}");
  health.deps.loadHabitsHealth = habitsStub([]);
  h = await H("", HEALTH);
  ok(h.status === 200 && h.body.ok === true && h.body.habits.mode === "testers", "Habits' module with no reasons: ok stays true");
  health.deps.loadHabitsHealth = async () => ({ habitsHealth: async () => { throw new Error("boom"); } });
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("habits_unavailable") && h.body.habits.error === true && !JSON.stringify(h.body).includes("boom"), "Habits' module that throws: reason habits_unavailable, no error text leaked");
  health.deps.loadHabitsHealth = async () => { throw Object.assign(new Error("Cannot find module"), { code: "ERR_MODULE_NOT_FOUND" }); };
  h = await H("", HEALTH);
  ok(h.status === 200 && !("habits" in h.body), "a failed import of the module: treated as not installed (no habits key, ok true)");
  health.deps.loadHabitsHealth = realLoad;
  ok(!/habit_ops_status|habits_status_failed/.test(readFileSync(new URL("../../supabase/migrations/20261220000100_ops.sql", import.meta.url), "utf8")) && !("habits" in (await (await call("ops_health")).json())),
    "public.ops_health() is ops only: no Habits merge in SQL, no 'habits' key");
  sql("insert into ops.alerts (key) values ('error_spike');");
  h = await H("", HEALTH);
  ok(h.status === 503 && h.body.reasons.includes("error_spike") && h.body.open_alerts.length === 1, "an open alert makes ok false and is listed");
  sql("delete from ops.alerts;");
  const counts = () => sql("select (select count(*) from ops.client_errors) || '|' || (select count(*) from ops.heartbeats) || '|' || (select count(*) from ops.alerts) || '|' || (select coalesce(sum(count), 0) from ops.unauth_hits)");
  const c0 = counts();
  h = await H("?simulate=fail");
  ok(h.status === 503 && JSON.stringify(h.body) === '{"ok":false}' && h.cc === "no-store", "?simulate=fail without the bearer: 503 {ok:false}, no-store");
  h = await H("?simulate=fail", HEALTH);
  ok(h.status === 503 && JSON.stringify(h.body) === '{"ok":false,"reasons":["simulated"]}', "?simulate=fail with the bearer: reasons ['simulated']");
  ok(counts() === c0, "?simulate=fail changes nothing");
  h = await H("");
  ok(h.status === 200, "healthy again afterwards");
  const all = bodies.join("\n");
  ok(!all.includes("@") && !/endpoint/i.test(all) && !all.includes("supabase.co") && !all.includes(SECRET) && !all.includes("sb_secret") && !all.includes(HEALTH) && !all.includes("Take creatine"),
    "no response body contains '@', 'endpoint', 'supabase.co', key material or a habit name (" + bodies.length + " bodies)");

  console.log("the real Habits block (production shape with the Habits migrations, the real module)");
  {
    // A second database: the full production shape (every migration, Habits included), the cron stub and a marker.
    // api/health.mjs loads the real api/_lib/habits-health.mjs, whose habit_ops_status() call goes (through the global
    // fetch, as on Vercel) to this database via the PostgREST stand-in, as does ops_health().
    const DB2 = DB + "_full";
    pg(["createdb", DB2]);
    const psql2 = (q) => pg(["psql", "-qtAX", "-v", "ON_ERROR_STOP=1", DB2], q);
    const PROD_REF = "ibuoklisbfeomrtjedui", PROD_URL = "https://" + PROD_REF + ".supabase.co";
    const savedEnv = { SUPABASE_URL: process.env.SUPABASE_URL, HABITS_SUPABASE_URL: process.env.HABITS_SUPABASE_URL };
    const savedFetch = globalThis.fetch, savedOpsFetch = opsLib.deps.fetch, savedNow = opsLib.deps.now;
    try {
      psql2("set client_min_messages = warning;\n" + shapes.production() + "\n" + readFileSync(new URL("../lib/cron-stub.sql", import.meta.url), "utf8") +
        "\ninsert into bm_private.environment values (true, 'production');");
      const rpc2 = pgrstRpc({ psql: psql2, secret: SECRET });
      const fetch2 = async (url, init) => (await rpc2(url, init)) || new Response("not found", { status: 404 });
      globalThis.fetch = fetch2; opsLib.deps.fetch = fetch2;
      opsLib.deps.now = () => Date.now() + 3600e3;   // a full rate-limit bucket for these calls, whatever ran before
      process.env.SUPABASE_URL = PROD_URL; process.env.HABITS_SUPABASE_URL = PROD_URL;
      health.deps.loadHabitsHealth = loadRealHabitsHealth;
      const mode = psql2("select mode from public.habit_config").trim();
      let hb = await H("", HEALTH);
      ok(rpc2.calls.includes("habit_ops_status") && rpc2.calls.includes("ops_health"), "the real module asked this database for habit_ops_status() (and health.mjs for ops_health()) (" + rpc2.calls.join(", ") + ")");
      ok(!!hb.body.habits && hb.body.habits.projectRef === PROD_REF && hb.body.habits.environment === "production" && hb.body.habits.mode === mode && !!mode && hb.body.projectRef === PROD_REF,
        "the habits block: projectRef '" + PROD_REF + "', environment 'production' (the marker), mode '" + mode + "' (habit_config) (" + JSON.stringify(hb.body.habits) + ")");
      ok(hb.status === 503 && hb.body.habits.reasons.includes("cleanup_not_scheduled") && hb.body.reasons.includes("cleanup_not_scheduled") && hb.body.habits.reasons.every((x) => hb.body.reasons.includes(x)),
        "no habits-cleanup job: 'cleanup_not_scheduled' in habits.reasons and in the top-level reasons (every Habits reason joins them), 503");
      hb = await H("");
      ok(hb.status === 503 && JSON.stringify(hb.body) === '{"ok":false}', "and without the bearer only {ok:false}");
      psql2("update bm_private.environment set name = 'staging';");
      hb = await H("", HEALTH);
      ok(hb.body.habits.environment === "staging" && hb.body.reasons.includes("environment_mismatch") && hb.body.environment === "staging",
        "the production project answered by a database marked 'staging': 'environment_mismatch' joins the top-level reasons");
      const txt = bodies.slice(-3).join("\n");
      ok(!txt.includes("supabase.co") && !txt.includes(SECRET) && !txt.includes("@"), "these bodies hold no full URL, key or email");
    } finally {
      globalThis.fetch = savedFetch; opsLib.deps.fetch = savedOpsFetch; opsLib.deps.now = savedNow;
      Object.assign(process.env, savedEnv);
      health.deps.loadHabitsHealth = async () => null;
      pg(["dropdb", DB2]);
    }
  }

  console.log("rate limits");
  opsLib.deps.now = () => 1e15;   // frozen clock: no refill
  const n0 = Number(sql("select count(*) from ops.client_errors"));
  const statuses = new Set();
  for (let i = 0; i < 70; i++) statuses.add((await report.POST(beacon({ ...valid, message: "flood " + i }))).status);
  const added = Number(sql("select count(*) from ops.client_errors")) - n0;
  ok(statuses.size === 1 && statuses.has(204) && added <= 60, "report flood: always 204, at most 60 stored by one instance (" + added + ")");
  const st = async (q, auth) => (await health.GET(hreq(q, auth))).status;
  const wrong = [];
  for (let i = 0; i < 30; i++) wrong.push(await st("", "not-the-health-secret"));
  ok(wrong.every((s) => s !== 429) && (await st("")) === 429, "health: requests with a wrong bearer use the anonymous bucket (30 of them empty it for requests with no bearer)");
  let last; for (let i = 0; i < 40; i++) last = await health.GET(hreq(""));
  ok(last.status === 429, "health: rate-limited per instance (429)");
  h = await H("", HEALTH);
  // (the report flood above opened an error_spike, so the answer is 503 with its reasons: what matters is that it is
  // the full bearer body and not a 429)
  ok((h.status === 200 || h.status === 503) && Array.isArray(h.body.reasons) && h.body.reasons.includes("error_spike") && h.body.projectRef === "abc" && "top_errors" in h.body,
    "health: with the anonymous bucket empty, a request with the bearer still gets its answer and the full body (" + h.status + ", reasons " + h.body.reasons + ")");
  const wrong2 = [];
  for (let i = 0; i < 40; i++) wrong2.push(await st("", "not-the-health-secret"));
  const monitor = [];
  for (let i = 0; i < 25; i++) monitor.push(await st("", HEALTH));
  ok(wrong2.every((s) => s === 429) && monitor.every((s) => s !== 429), "health: wrong-bearer requests are refused from the anonymous bucket and never use the monitor's (25 bearer requests after them: none 429)");
  h = await H("?simulate=fail");
  ok(h.status === 503 && JSON.stringify(h.body) === '{"ok":false}', "health: ?simulate=fail without the bearer still answers 503 {ok:false} with the anonymous bucket empty");
} catch (e) {
  ok(false, "error: " + String(e.stack || e).slice(0, 800) + " " + String(e.stderr || "").slice(0, 400));
} finally {
  pg(["dropdb", DB]);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
