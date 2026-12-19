// API tests for /api/habits/* against a REAL local Postgres, built as the staging shape (tests/lib/schema-shapes.js:
// Supabase stand-ins, tests/lib/mark-staging.sql, then the files from `node tools/build-staging-setup.mjs --list`).
// Supabase's REST/Auth calls are routed to that database (as service_role / a verified test user), and the
// push service is faked after real Web Push encryption, so nothing leaves this machine.
//   node tests/habits/api.test.mjs   (skips without local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set it fails instead)
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import webpush from "web-push";
import { pgrstRpc } from "../lib/pgrst-rpc.mjs";

const DB = "bm_habits_api_" + process.pid;
const isRoot = process.getuid && process.getuid() === 0;
const pg = (args, input) => isRoot
  ? execFileSync("su", ["postgres", "-c", args.map((a) => `'${String(a).replace(/'/g, "'\\''")}'`).join(" ")], { input, encoding: "utf8" })
  : execFileSync(args[0], args.slice(1), { input, encoding: "utf8" });
try { pg(["psql", "-tAc", "select 1"]); } catch { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
const sql = (q) => pg(["psql", "-qtAX", "-v", "ON_ERROR_STOP=1", DB], q).trim();

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

pg(["createdb", DB]);
try {
  pg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", DB], "set client_min_messages = warning;\n" + createRequire(import.meta.url)("../lib/schema-shapes.js").staging());
  sql(`insert into auth.users values ('11111111-1111-1111-1111-111111111111', 'tester@example.test', now()), ('22222222-2222-2222-2222-222222222222', 'ordinary@example.test', now());
       select habit_enroll_tester('tester@example.test');
       insert into habit_settings (user_id, time_zone) values ('11111111-1111-1111-1111-111111111111', 'UTC');`);

  // ---------- configuration ----------
  const vapid = webpush.generateVAPIDKeys();
  Object.assign(process.env, {
    HABITS_ALLOWED_HOSTS: "habits-staging.example.test",
    HABITS_SUPABASE_URL: "https://staging.supabase.test",
    HABITS_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    HABITS_SUPABASE_SECRET_KEY: "sb_secret_test_value_never_public",
    HABITS_VAPID_PUBLIC_KEY: vapid.publicKey, HABITS_VAPID_PRIVATE_KEY: vapid.privateKey,
    HABITS_VAPID_SUBJECT: "mailto:test@example.test",
    HABITS_DISPATCH_SECRET: "dispatch-secret-for-tests-only", HABITS_DISPATCH_ENABLED: "",
    HABITS_PUSH_ENABLED: "1"   // Preview staging sets it for testers; the "push off" cases below unset it
  });
  const lib = await import("../../api/_lib/habits.mjs");
  const env = await import("../../api/habits/env.mjs");
  const device = await import("../../api/habits/device.mjs");
  const test = await import("../../api/habits/test.mjs");
  const dispatch = await import("../../api/habits/dispatch.mjs");

  // ---------- fake Supabase (backed by the real database) ----------
  // RPCs go through tests/lib/pgrst-rpc.mjs (C8): only schema public, as service_role, PostgREST-shaped answers.
  const TOKENS = { "tok-tester-aaaaaaaaaaaaaaaaaaaaaaaaaa": "11111111-1111-1111-1111-111111111111", "tok-ordinary-aaaaaaaaaaaaaaaaaaaaaaaa": "22222222-2222-2222-2222-222222222222" };
  const rpc = pgrstRpc({ psql: (text) => pg(["psql", "-qtAX", "-v", "ON_ERROR_STOP=1", DB], text), secret: lib.cfg().secret });
  lib.deps.fetch = async (url, init = {}) => {
    const u = new URL(url), h = init.headers || {};
    if (u.pathname === "/auth/v1/user") {
      const t = (h.authorization || "").replace("Bearer ", "");
      return TOKENS[t] ? new Response(JSON.stringify({ id: TOKENS[t], email: "x" })) : new Response("{}", { status: 401 });
    }
    return (await rpc(url, init)) || new Response("not found", { status: 404 });
  };
  // fake push service: real encryption, chosen status
  let pushStatus = 201; const pushed = [];
  lib.deps.webpush = {
    sendNotification: async (sub, payload, opts) => {
      const details = webpush.generateRequestDetails(sub, payload, opts);   // throws if keys/VAPID are wrong
      pushed.push({ endpoint: sub.endpoint, ttl: opts.TTL, topic: opts.topic, encrypted: details.body.length > 0, payload: JSON.parse(payload), auth: details.headers.Authorization });
      if (pushStatus >= 400) { const e = new Error("push error"); e.statusCode = pushStatus; throw e; }
      return { statusCode: pushStatus };
    }
  };

  const HOST = "habits-staging.example.test";
  const req = (p, { method = "POST", host = HOST, origin = "https://" + HOST, token, body, headers = {} } = {}) =>
    new Request("https://" + host + p, { method, headers: { host, ...(origin ? { origin } : {}), ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json", ...headers }, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
  const TESTER = "tok-tester-aaaaaaaaaaaaaaaaaaaaaaaaaa", ORDINARY = "tok-ordinary-aaaaaaaaaaaaaaaaaaaaaaaa";
  const INSTALL = "cccccccc-0000-4000-8000-000000000001";
  const sub = (id) => ({ endpoint: "https://web.push.apple.com/QK" + id, keys: { p256dh: (await_keys.p256dh), auth: await_keys.auth } });
  // a real browser-style key pair for the subscription
  const ecdh = (await import("node:crypto")).createECDH("prime256v1"); ecdh.generateKeys();
  const await_keys = { p256dh: ecdh.getPublicKey().toString("base64url"), auth: Buffer.from("0123456789abcdef").toString("base64url") };

  console.log("env");
  let txt = await (await env.GET(req("/api/habits/env", { method: "GET", host: "www.bodymath.io" }))).text();
  ok(/"enabled":false/.test(txt) && /"host"/.test(txt), "live site: Habits reported off");
  txt = await (await env.GET(req("/api/habits/env", { method: "GET", host: "someone-else.vercel.app" }))).text();
  ok(/"enabled":false/.test(txt), "unlisted host: off");
  txt = await (await env.GET(req("/api/habits/env", { method: "GET" }))).text();
  ok(/"enabled":true/.test(txt) && txt.includes(vapid.publicKey) && txt.includes("sb_publishable_test"), "staging host: public config");
  ok(!txt.includes(vapid.privateKey) && !txt.includes("sb_secret") && !txt.includes("dispatch-secret"), "no private key or secret in the page config");

  console.log("push off (HABITS_PUSH_ENABLED unset): device and test are 404 before the body or the session is read");
  {
    const seen = [];
    const inner = lib.deps.fetch;
    lib.deps.fetch = async (url, init) => { seen.push(String(url)); return inner(url, init); };
    const saved0 = { ...process.env };
    try {
      for (const [mode, host, extra] of [["staging", HOST, {}], ["live", "www.bodymath.io", { SUPABASE_URL: "https://prodref.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_prod", SUPABASE_SECRET_KEY: saved0.HABITS_SUPABASE_SECRET_KEY }]]) {
        delete process.env.HABITS_PUSH_ENABLED;
        if (mode === "live") { delete process.env.HABITS_SUPABASE_URL; delete process.env.HABITS_SUPABASE_PUBLISHABLE_KEY; delete process.env.HABITS_SUPABASE_SECRET_KEY; }
        Object.assign(process.env, { HABITS_MODE: mode, ...extra });
        for (const v of [undefined, "0", "true"]) {
          if (v === undefined) delete process.env.HABITS_PUSH_ENABLED; else process.env.HABITS_PUSH_ENABLED = v;
          seen.length = 0;
          const rq = req("/api/habits/device", { host, origin: "https://" + host, token: TESTER, body: { action: "register", installation_id: INSTALL, subscription: sub(9) } });
          let rr = await device.POST(rq);
          const db = await rr.json();
          const rq2 = req("/api/habits/test", { host, origin: "https://" + host, token: TESTER, body: { installation_id: INSTALL } });
          const rt = await test.POST(rq2);
          const tb = await rt.json();
          ok(rr.status === 404 && db.error === "Not found." && rt.status === 404 && tb.error === "Not found." && !rq.bodyUsed && !rq2.bodyUsed && seen.length === 0,
            `${mode}, HABITS_PUSH_ENABLED=${v === undefined ? "unset" : JSON.stringify(v)}: device register and test answer 404 {error:'Not found.'}, the body unread, no Supabase call (${seen.length})`);
        }
        ok(sql("select count(*) from habit_devices") === "0", `${mode}: no habit_devices row was created`);
        if (mode === "live") {
          const t = await (await env.GET(req("/api/habits/env", { method: "GET", host }))).text();
          ok(/"pushReady":false/.test(t), "live with push off: env says pushReady false (" + t.trim().slice(0, 100) + ")");
        }
        for (const k of Object.keys(process.env)) if (!(k in saved0)) delete process.env[k];
        Object.assign(process.env, saved0);
      }
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved0)) delete process.env[k];
      Object.assign(process.env, saved0);
      lib.deps.fetch = inner;
    }
  }

  console.log("device");
  let r = await device.POST(req("/api/habits/device", { body: { action: "register", installation_id: INSTALL, subscription: sub(1) } }));
  ok(r.status === 401, "signed out: 401");
  r = await device.POST(req("/api/habits/device", { token: ORDINARY, body: { action: "register", installation_id: INSTALL, subscription: sub(1) } }));
  ok(r.status === 403, "ordinary account: 403 (database refuses non-testers)");
  r = await device.POST(req("/api/habits/device", { token: TESTER, host: "www.bodymath.io", origin: "https://www.bodymath.io", body: { action: "register", installation_id: INSTALL, subscription: sub(1) } }));
  ok(r.status === 404, "live site: 404");
  r = await device.POST(req("/api/habits/device", { token: TESTER, origin: "https://evil.example", body: { action: "register", installation_id: INSTALL, subscription: sub(1) } }));
  ok(r.status === 403, "other origin: 403");
  r = await device.POST(req("/api/habits/device", { token: TESTER, body: { action: "register", installation_id: INSTALL, subscription: { endpoint: "https://169.254.169.254/latest", keys: await_keys } } }));
  ok(r.status === 422, "non push-service endpoint refused (no server-side requests to arbitrary URLs)");
  r = await device.POST(req("/api/habits/device", { token: TESTER, body: { action: "register", installation_id: INSTALL, user_id: "22222222-2222-2222-2222-222222222222", subscription: sub(1) } }));
  ok(r.status === 200 && sql("select user_id from habit_devices") === "11111111-1111-1111-1111-111111111111", "tester: registered to the verified user (body user_id ignored)");

  console.log("test notification");
  r = await test.POST(req("/api/habits/test", { token: ORDINARY, body: { installation_id: INSTALL } }));
  ok(r.status === 403, "ordinary account cannot send tests");
  r = await test.POST(req("/api/habits/test", { token: TESTER, body: { installation_id: INSTALL } }));
  let b = await r.json();
  ok(b.accepted === true && pushed.length === 1 && pushed[0].encrypted && /^vapid t=/.test(pushed[0].auth), "tester: test encrypted, VAPID-signed and accepted by the push service");
  ok(pushed[0].payload.title === "Bodymath Test" && sql("select status from habit_dispatch where kind = 'test'") === "sent", "test went through the outbox and was recorded as sent");
  r = await test.POST(req("/api/habits/test", { token: TESTER, body: { installation_id: "cccccccc-0000-4000-8000-000000000099" } }));
  ok(r.status === 409, "unknown installation: not connected");
  pushStatus = 410;
  b = await (await test.POST(req("/api/habits/test", { token: TESTER, body: { installation_id: INSTALL } }))).json();
  ok(b.accepted === false && b.code === "subscription_gone" && sql("select enabled from habit_devices") === "f", "410 from the push service: device disabled, page told to reconnect");
  pushStatus = 201;
  await device.POST(req("/api/habits/device", { token: TESTER, body: { action: "register", installation_id: INSTALL, subscription: sub(2) } }));
  ok(sql("select enabled from habit_devices") === "t", "reconnect re-enables the device");

  console.log("dispatch");
  r = await dispatch.POST(req("/api/habits/dispatch", { origin: null }));
  ok(r.status === 401, "no secret: 401");
  r = await dispatch.POST(req("/api/habits/dispatch", { origin: null, headers: { authorization: "Bearer wrong" } }));
  ok(r.status === 401, "wrong secret: 401");
  const AUTH = { authorization: "Bearer dispatch-secret-for-tests-only" };
  b = await (await dispatch.POST(req("/api/habits/dispatch", { origin: null, headers: AUTH }))).json();
  ok(b.skipped, "HABITS_DISPATCH_ENABLED off: nothing sent");
  process.env.HABITS_DISPATCH_ENABLED = "1";
  // a habit due right now (UTC account, reminder this minute)
  sql(`insert into habits (id, user_id, name, kind, cadence, start_date, reminder_enabled, reminder_time)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'Take creatine', 'binary', 'daily', current_date - 1, true, date_trunc('minute', (now() at time zone 'UTC')::time));
       insert into habit_revisions values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', current_date - 1, 1, 127);`);
  pushed.length = 0;
  b = await (await dispatch.POST(req("/api/habits/dispatch", { origin: null, headers: AUTH }))).json();
  ok(b.counts && b.counts.sent === 1 && pushed.length === 1 && pushed[0].payload.body === "Your habit reminder is ready.", "due reminder sent once, private wording");
  ok(pushed[0].payload.url.startsWith("/habits/?habit=aaaaaaaa") && pushed[0].ttl > 0 && pushed[0].ttl <= 1800 && pushed[0].topic.length <= 32, "opens the habit; finite TTL; topic set");
  b = await (await dispatch.POST(req("/api/habits/dispatch", { origin: null, headers: AUTH }))).json();
  ok(b.counts.claimed === 0 && pushed.length === 1, "second run: no duplicate");
  r = await dispatch.POST(req("/api/habits/dispatch", { origin: null, host: "www.bodymath.io", headers: AUTH }));
  ok(r.status === 404, "live site: sender not reachable");
  // tester removed -> nothing
  sql(`delete from habit_dispatch; select habit_remove_tester('tester@example.test');`);
  b = await (await dispatch.POST(req("/api/habits/dispatch", { origin: null, headers: AUTH }))).json();
  ok(b.counts.claimed === 0 && pushed.length === 1, "removed tester: sender sends nothing");
  sql(`select habit_enroll_tester('tester@example.test');`);

  console.log("sign-out detaches");
  r = await device.POST(req("/api/habits/device", { token: TESTER, body: { action: "forget", installation_id: INSTALL } }));
  ok(r.status === 200 && sql("select count(*) from habit_devices") === "0", "forget: this installation detached from the account");

  // ---------- HABITS_MODE (off | staging | live) and the credential names (H7) ----------
  const saved = { ...process.env };
  const restore = () => { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); };
  const urls = [];
  const realFetch = lib.deps.fetch;
  lib.deps.fetch = async (url, init) => { urls.push(new URL(url).origin); return realFetch(url, init); };
  const LIVE = "www.bodymath.io";
  const liveReq = (p, o = {}) => req(p, { host: LIVE, origin: "https://" + LIVE, ...o });

  console.log("HABITS_MODE");
  ok(lib.habitsMode({}) === "staging" && lib.habitsMode({ HABITS_MODE: "LIVE" }) === "live" && lib.habitsMode({ HABITS_MODE: "on" }) === "off",
    "unset = staging (the Preview setup), case-insensitive, an unknown value fails closed (off)");

  process.env.HABITS_MODE = "staging";
  for (const h of ["bodymath.io", "www.bodymath.io", "trainbloom-calculators.vercel.app"]) {
    ok(!lib.hostAllowed(req("/", { host: h }), lib.cfg()), "staging: refuses " + h);
  }
  txt = await (await env.GET(req("/api/habits/env", { method: "GET", host: LIVE }))).text();
  ok(/"enabled":false/.test(txt), "staging + www.bodymath.io: env says off");
  r = await device.POST(liveReq("/api/habits/device", { token: TESTER, body: { action: "forget", installation_id: INSTALL } }));
  ok(r.status === 404, "staging + www.bodymath.io: device 404");

  // live: the production credentials under the shared names (SUPABASE_*); the legacy HABITS_SUPABASE_* names unset
  delete process.env.HABITS_ALLOWED_HOSTS; delete process.env.HABITS_SUPABASE_URL; delete process.env.HABITS_SUPABASE_PUBLISHABLE_KEY; delete process.env.HABITS_SUPABASE_SECRET_KEY;
  Object.assign(process.env, { HABITS_MODE: "live", SUPABASE_URL: "https://prodref.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_prod", SUPABASE_SECRET_KEY: saved.HABITS_SUPABASE_SECRET_KEY });
  ok(lib.hostAllowed(req("/", { host: "bodymath.io" }), lib.cfg()) && lib.hostAllowed(req("/", { host: "www.bodymath.io" }), lib.cfg()), "live: accepts bodymath.io and www.bodymath.io");
  ok(!lib.hostAllowed(req("/", { host: HOST }), lib.cfg()) && !lib.hostAllowed(req("/", { host: "trainbloom-calculators-git-x.vercel.app" }), lib.cfg()) && !lib.hostAllowed(req("/", { host: "evilbodymath.io" }), lib.cfg()),
    "live: refuses the staging host, previews and look-alikes");
  let er = await env.GET(req("/api/habits/env", { method: "GET", host: LIVE }));
  txt = await er.text();
  const liveEnv = JSON.parse(txt.replace(/^window\.BM_HABITS_ENV = /, "").replace(/;\s*$/, ""));
  ok(er.status === 200 && liveEnv.enabled === true && liveEnv.live === true && liveEnv.vapidPublicKey === vapid.publicKey && liveEnv.pushReady === true,
    "live + www.bodymath.io: env {enabled, live, vapidPublicKey, pushReady} " + txt.trim().slice(0, 120));
  ok(!/supabase\.co|sb_publishable|sb_secret|supabaseUrl|supabaseKey/.test(txt) && Object.keys(liveEnv).sort().join() === "enabled,live,pushReady,vapidPublicKey",
    "live env never echoes the project URL or a key");
  txt = await (await env.GET(req("/api/habits/env", { method: "GET", host: HOST }))).text();
  ok(/"enabled":false/.test(txt), "live + another host: env says off");
  urls.length = 0;
  r = await device.POST(liveReq("/api/habits/device", { token: TESTER, body: { action: "register", installation_id: INSTALL, subscription: sub(3) } }));
  ok(r.status === 200 && sql("select count(*) from habit_devices where enabled") === "1", "live + www.bodymath.io: a tester's device registers");
  ok(urls.length > 0 && urls.every((u) => u === "https://prodref.supabase.co"), "live: server calls go to SUPABASE_URL (" + [...new Set(urls)].join(", ") + ")");
  r = await device.POST(liveReq("/api/habits/device", { token: TESTER, origin: "https://" + HOST, body: { action: "forget", installation_id: INSTALL } }));
  ok(r.status === 403, "live: a POST from another origin is refused");
  r = await device.POST(liveReq("/api/habits/device", { token: TESTER, body: { action: "forget", installation_id: INSTALL } }));
  ok(r.status === 200, "live: forget works");

  console.log("credential names (api/_lib/env.mjs projectConfig)");
  const { projectConfig } = await import("../../api/_lib/env.mjs");
  let pc = projectConfig({ SUPABASE_URL: "https://a.supabase.co/", HABITS_SUPABASE_URL: "https://a.supabase.co", SUPABASE_PUBLISHABLE_KEY: "p", SUPABASE_SECRET_KEY: "s" });
  ok(pc.url === "https://a.supabase.co" && pc.publishable === "p" && pc.secret === "s" && !pc.error, "shared names first; the same value under a legacy name is fine");
  pc = projectConfig({ HABITS_SUPABASE_URL: "https://h.supabase.co", PHOTOS_SUPABASE_URL: "https://h.supabase.co", HABITS_SUPABASE_PUBLISHABLE_KEY: "hp", PHOTOS_SUPABASE_SECRET_KEY: "ps" });
  ok(pc.url === "https://h.supabase.co" && pc.publishable === "hp" && pc.secret === "ps" && !pc.error, "falls back to HABITS_SUPABASE_*, then PHOTOS_SUPABASE_*");
  pc = projectConfig({ SUPABASE_URL: "https://prod.supabase.co", HABITS_SUPABASE_URL: "https://staging.supabase.co" });
  ok(pc.error === "config" && /(^|\W)SUPABASE_URL(\W|$)/.test(pc.conflicts.join(" ")) && /HABITS_SUPABASE_URL/.test(pc.conflicts.join(" ")) && !JSON.stringify(pc.conflicts).includes("supabase.co"), "two names that disagree: a config error naming them (never the values)");
  process.env.HABITS_SUPABASE_URL = "https://stagingref.supabase.co";
  txt = await (await env.GET(req("/api/habits/env", { method: "GET", host: LIVE }))).text();
  ok(/"enabled":false/.test(txt) && /"config"/.test(txt) && !/stagingref|prodref/.test(txt), "live with disagreeing names: env reports a config problem and no URL");
  r = await device.POST(liveReq("/api/habits/device", { token: TESTER, body: { action: "forget", installation_id: INSTALL } }));
  ok(r.status === 503, "live with disagreeing names: device refuses (not configured)");
  delete process.env.HABITS_SUPABASE_URL;

  console.log("HABITS_MODE=off");
  process.env.HABITS_MODE = "off";
  for (const h of [LIVE, HOST]) {
    er = await env.GET(req("/api/habits/env", { method: "GET", host: h }));
    ok(er.status === 404, "off: env 404 on " + h);
    r = await device.POST(req("/api/habits/device", { host: h, origin: "https://" + h, token: TESTER, body: { action: "forget", installation_id: INSTALL } }));
    ok(r.status === 404, "off: device 404 on " + h);
    r = await test.POST(req("/api/habits/test", { host: h, origin: "https://" + h, token: TESTER, body: { installation_id: INSTALL } }));
    ok(r.status === 404, "off: test 404 on " + h);
    r = await dispatch.POST(req("/api/habits/dispatch", { host: h, origin: null, headers: AUTH }));
    ok(r.status === 404, "off: dispatch 404 on " + h);
  }
  restore(); lib.deps.fetch = realFetch;
} finally {
  pg(["dropdb", DB]);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
