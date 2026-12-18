// API tests for /api/habits/* against a REAL local Postgres (Supabase stand-ins + the staging migration).
// Supabase's REST/Auth calls are routed to that database (as service_role / a verified test user), and the
// push service is faked after real Web Push encryption, so nothing leaves this machine.
//   node tests/habits/api.test.mjs   (skips without local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set it fails instead)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import webpush from "web-push";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DB = "bm_habits_api_" + process.pid;
const isRoot = process.getuid && process.getuid() === 0;
const pg = (args, input) => isRoot
  ? execFileSync("su", ["postgres", "-c", args.map((a) => `'${String(a).replace(/'/g, "'\\''")}'`).join(" ")], { input, encoding: "utf8" })
  : execFileSync(args[0], args.slice(1), { input, encoding: "utf8" });
try { pg(["psql", "-tAc", "select 1"]); } catch { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }
const read = (p) => readFileSync(path.join(root, p), "utf8");
const sql = (q) => pg(["psql", "-qtAX", "-v", "ON_ERROR_STOP=1", DB], q).trim();

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

pg(["createdb", DB]);
try {
  pg(["psql", "-q", "-X", "-v", "ON_ERROR_STOP=1", DB], read("tests/habits/supabase-stub.sql") + read("supabase/staging/habits/001_habits.sql"));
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
    HABITS_DISPATCH_SECRET: "dispatch-secret-for-tests-only", HABITS_DISPATCH_ENABLED: ""
  });
  const lib = await import("../../api/_lib/habits.mjs");
  const env = await import("../../api/habits/env.mjs");
  const device = await import("../../api/habits/device.mjs");
  const test = await import("../../api/habits/test.mjs");
  const dispatch = await import("../../api/habits/dispatch.mjs");

  // ---------- fake Supabase (backed by the real database) ----------
  const TOKENS = { "tok-tester-aaaaaaaaaaaaaaaaaaaaaaaaaa": "11111111-1111-1111-1111-111111111111", "tok-ordinary-aaaaaaaaaaaaaaaaaaaaaaaa": "22222222-2222-2222-2222-222222222222" };
  const SETOF = new Set(["habit_dispatch_claim", "habit_test_claim"]);
  const lit = (v) => v === null || v === undefined ? "NULL" : typeof v === "boolean" || typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
  const calls = [];
  lib.deps.fetch = async (url, init = {}) => {
    const u = new URL(url), h = init.headers || {};
    if (u.pathname === "/auth/v1/user") {
      const t = (h.authorization || "").replace("Bearer ", "");
      return TOKENS[t] ? new Response(JSON.stringify({ id: TOKENS[t], email: "x" })) : new Response("{}", { status: 401 });
    }
    const m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname);
    if (m) {
      if (h.apikey !== process.env.HABITS_SUPABASE_SECRET_KEY) return new Response('{"message":"bad key"}', { status: 401 });
      calls.push(m[1]);
      const args = JSON.parse(init.body || "{}"), list = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
      const q = SETOF.has(m[1]) ? `select coalesce(jsonb_agg(t), '[]'::jsonb) from ${m[1]}(${list}) t` : `select to_jsonb(${m[1]}(${list}))`;
      try { return new Response(sql("set role service_role; " + q).split("\n").pop()); }
      catch (e) { const msg = /ERROR:\s+(.*)/.exec(String(e.stderr || e.message)); return new Response(JSON.stringify({ message: msg ? msg[1] : "error" }), { status: 400 }); }
    }
    return new Response("not found", { status: 404 });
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
} finally {
  pg(["dropdb", DB]);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
