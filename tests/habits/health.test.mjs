// The Habits block of GET /api/health (api/_lib/habits-health.mjs), with a fake fetch standing in for PostgREST
// (nothing leaves this machine). api/health.mjs (X4) mounts createHealthHandler; this file tests the module directly.
//   node tests/habits/health.test.mjs
const { habitsHealth, createHealthHandler, projectRefOf, bearerMatches } = await import("../../api/_lib/habits-health.mjs");

const SECRET = "sb_secret_test_health_service_key_value";
const HEALTH = "ops-health-test-secret-0123456789";
const REF = "abcdefghij0123456789";
const URL0 = "https://" + REF + ".supabase.co";
const ENV = { SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPABASE_SECRET_KEY: SECRET, OPS_HEALTH_SECRET: HEALTH };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const recent = new Date(Date.now() - 3600e3).toISOString();
const healthy = () => ({
  environment: "production", mode: "off", push_enabled: false, accounts_with_habits: 3, check_ins_24h: 12,
  table_rows: { habit_entries: 40, habit_dispatch: 0, habit_receipts: 0, habit_rate_hits: 2 },
  cleanup: { scheduled: true, last_run: recent, last_success: recent }, push: null, reasons: [], ok: true,
  // fields a careless status function could add: never passed through
  debug: { email: "person@example.test", habit: "Drink water secret habit", endpoint: "https://fcm.googleapis.com/fcm/send/xyz" },
});

// fake(status, body | thrower): records calls; answers the RPC
function fake(status = 200, body = healthy()) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (typeof body === "function") return body();
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  fn.calls = calls;
  return fn;
}
const req = (path = "/api/health", bearer) => new Request("https://www.bodymath.io" + path, { headers: bearer ? { authorization: "Bearer " + bearer } : {} });
const run = async (opts, path, bearer) => { const r = await createHealthHandler(opts)(req(path, bearer)); const text = await r.text(); return { status: r.status, text, body: JSON.parse(text) }; };

console.log("1. projectRef from the configured URL");
{
  ok(projectRefOf(URL0) === REF, "https://<20-character ref>.supabase.co -> the ref");
  ok(projectRefOf("https://ibuoklisbfeomrtjedui.supabase.co/") === "ibuoklisbfeomrtjedui", "production URL -> production ref");
  ok(projectRefOf("not a url") === null, "'not a url' -> null");
  for (const u of ["https://db.example.com", "https://abc.supabase.co", "https://abcdefghij01234567890.supabase.co", "https://abcdefghij0123456789.supabase.co.evil.test",
    "https://x.abcdefghij0123456789.supabase.co", "http://abcdefghij0123456789.supabase.co", "https://abcdefghij0123456789.supabase.co:8443", "http://127.0.0.1:54321"])
    ok(projectRefOf(u) === null, `${u} is not a Supabase project host -> null`);
  for (const u of ["https://db.example.com", "https://abc.supabase.co", "http://127.0.0.1:54321"]) {
    const f = fake(); const h = await habitsHealth({ env: { ...ENV, SUPABASE_URL: u }, fetch: f });
    ok(h.ok === false && h.habits.projectRef === null && JSON.stringify(h.reasons) === '["config"]' && f.calls.length === 0, `SUPABASE_URL ${u}: projectRef null, reason 'config', no request`);
  }
  {
    const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
    let h = await habitsHealth({ env: { ...ENV, SUPABASE_URL: PROD }, fetch: fake(200, { ...healthy(), environment: "staging" }) });
    ok(h.ok === false && h.habits.projectRef === "ibuoklisbfeomrtjedui" && h.reasons.includes("environment_mismatch"), "production ref answered by a database marked 'staging': reason 'environment_mismatch'");
    h = await habitsHealth({ env: { ...ENV, SUPABASE_URL: PROD }, fetch: fake() });
    ok(h.ok === true && !h.reasons.includes("environment_mismatch"), "production ref with environment 'production': healthy");
    h = await habitsHealth({ env: ENV, fetch: fake(200, { ...healthy(), environment: "staging" }) });
    ok(h.ok === true && h.habits.environment === "staging", "another project marked 'staging': no mismatch");
    const r = await run({ env: { ...ENV, SUPABASE_URL: PROD }, fetch: fake(200, { ...healthy(), environment: "staging" }) });
    ok(r.status === 503 && r.text === '{"ok":false}', "the mismatch makes the unauthenticated answer 503 {ok:false}");
  }
  const f = fake();
  const h = await habitsHealth({ env: ENV, fetch: f });
  ok(h.ok === true && h.habits.projectRef === REF && h.habits.environment === "production", "healthy: ok, projectRef from the URL, environment from the RPC");
  ok(f.calls.length === 1 && f.calls[0].url === URL0 + "/rest/v1/rpc/habit_ops_status" && f.calls[0].init.method === "POST", "one POST to /rest/v1/rpc/habit_ops_status");
  const hd = f.calls[0].init.headers;
  ok(hd.apikey === SECRET && hd.authorization === "Bearer " + SECRET && !("content-profile" in hd), "service key as apikey and bearer; no Content-Profile");
  const bad = await habitsHealth({ env: { ...ENV, SUPABASE_URL: "not a url" }, fetch: fake() });
  ok(bad.ok === false && bad.habits.projectRef === null && bad.reasons.includes("config"), "'not a url' -> projectRef null and reason 'config'");
  const f2 = fake();
  const conflict = await habitsHealth({ env: { ...ENV, HABITS_SUPABASE_URL: "https://other.supabase.co" }, fetch: f2 });
  ok(conflict.ok === false && conflict.reasons.includes("config") && f2.calls.length === 0, "two different URLs set: 'config', no request");
  const legacy = await habitsHealth({ env: { HABITS_SUPABASE_URL: "https://stgstgstgstgstgstg12.supabase.co", HABITS_SUPABASE_SECRET_KEY: SECRET }, fetch: fake() });
  ok(legacy.ok === true && legacy.habits.projectRef === "stgstgstgstgstgstg12", "legacy HABITS_SUPABASE_* names read through projectConfig");
  const nokey = await habitsHealth({ env: { SUPABASE_URL: URL0 }, fetch: fake() });
  ok(nokey.ok === false && nokey.reasons.includes("config"), "no service key -> 'config'");
}

console.log("2. reasons from habit_ops_status make it unhealthy");
{
  const unmarked = { ...healthy(), environment: null, reasons: ["environment_unmarked"], ok: false };
  let r = await run({ env: ENV, fetch: fake(200, unmarked) }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.ok === false && r.body.habits.environment === null && r.body.habits.reasons.includes("environment_unmarked"), "environment null + environment_unmarked -> 503");
  r = await run({ env: ENV, fetch: fake(200, { ...healthy(), environment: null, reasons: [] }) }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.habits.reasons.includes("environment_unmarked"), "environment null without the reason still -> 503 environment_unmarked");
  const backlog = { ...healthy(), push_enabled: true, push: { backlog: 300, failed_24h: 0, expired_24h: 0 }, reasons: ["backlog"], ok: false };
  r = await run({ env: ENV, fetch: fake(200, backlog) }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.habits.reasons.includes("backlog") && r.body.habits.push.backlog === 300 && r.body.habits.push_enabled === true, "300 overdue dispatch rows with push on -> 503 'backlog'");
  const old = new Date(Date.now() - 27 * 3600e3).toISOString();
  const cleanup = { ...healthy(), cleanup: { scheduled: true, last_run: old, last_success: old }, reasons: ["cleanup"], ok: false };
  r = await run({ env: ENV, fetch: fake(200, cleanup) }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.reasons.includes("cleanup"), "cleanup last run older than 26 h -> 503 'cleanup'");
  const nojob = { ...healthy(), cleanup: { scheduled: false, last_run: null, last_success: null }, reasons: ["cleanup_not_scheduled"], ok: false };
  r = await run({ env: ENV, fetch: fake(200, nojob) }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.reasons.includes("cleanup_not_scheduled"), "missing job -> 503 'cleanup_not_scheduled'");
  r = await run({ env: ENV, fetch: fake(200, nojob) });
  ok(r.status === 503 && r.text === '{"ok":false}', "unhealthy without the bearer: 503 and exactly {ok:false}");
}

console.log("3. unreachable database");
{
  let h = await habitsHealth({ env: ENV, fetch: fake(0, () => { throw new TypeError("fetch failed"); }) });
  ok(h.ok === false && h.reasons.includes("unreachable") && h.habits.projectRef === REF, "network error -> 'unreachable' (projectRef still reported)");
  h = await habitsHealth({ env: ENV, fetch: fake(503, { message: "upstream" }) });
  ok(h.ok === false && h.reasons.includes("unreachable"), "5xx -> 'unreachable'");
  h = await habitsHealth({ env: ENV, fetch: fake(0, () => new Response("<html>", { status: 200 })) });
  ok(h.ok === false && h.reasons.includes("unreachable"), "non-JSON answer -> 'unreachable'");
  const r = await run({ env: ENV, fetch: fake(502, {}) });
  ok(r.status === 503 && r.text === '{"ok":false}', "endpoint: 503 {ok:false}");
}

console.log("4. the endpoint: bearer, simulate, body shape");
{
  let r = await run({ env: ENV, fetch: fake() });
  ok(r.status === 200 && r.text === '{"ok":true}' && Object.keys(r.body).length === 1, "no bearer: 200 and exactly {ok:true}, no habits block");
  r = await run({ env: ENV, fetch: fake() }, "/api/health", "wrong-secret");
  ok(r.status === 200 && r.text === '{"ok":true}', "wrong bearer: only {ok}");
  r = await run({ env: { ...ENV, OPS_HEALTH_SECRET: "" }, fetch: fake() }, "/api/health", "");
  ok(r.text === '{"ok":true}', "OPS_HEALTH_SECRET unset: never the detail");
  r = await run({ env: ENV, fetch: fake() }, "/api/health", HEALTH);
  ok(r.status === 200 && r.body.ok === true && r.body.habits.projectRef === REF && r.body.habits.environment === "production" && r.body.habits.mode === "off", "bearer: 200 with habits.projectRef, environment, mode");
  ok(Array.isArray(r.body.habits.reasons) && r.body.habits.reasons.length === 0 && r.body.habits.push_enabled === false && r.body.habits.table_rows.habit_entries === 40, "bearer: reasons, push_enabled and the status counts");
  const f = fake();
  r = await run({ env: ENV, fetch: f }, "/api/health?simulate=fail", HEALTH);
  ok(r.status === 503 && r.body.ok === false && JSON.stringify(r.body.reasons) === '["simulated"]', "?simulate=fail with the bearer -> 503 'simulated'");
  r = await run({ env: ENV, fetch: f }, "/api/health?simulate=fail");
  ok(r.status === 503 && r.text === '{"ok":false,"reasons":["simulated"]}', "?simulate=fail without the bearer -> 503 {ok:false, reasons:['simulated']} (C14)");
  ok(f.calls.length === 0, "simulate never calls the database");
  r = await run({ env: ENV, fetch: fake() }, "/api/health?simulate=yes");
  ok(r.status === 200, "any other simulate value is ignored");
  const checksBad = async () => ({ ok: false, reasons: ["ops_stale"], detail: { stale: ["ops-check"] } });
  r = await run({ env: ENV, fetch: fake(), checks: checksBad }, "/api/health", HEALTH);
  ok(r.status === 503 && r.body.reasons.includes("ops_stale") && r.body.ops_health.stale[0] === "ops-check" && r.body.habits.reasons.length === 0, "another check failing (X4) -> 503, its detail next to habits");
  r = await run({ env: ENV, fetch: fake(), checks: async () => { throw new Error("boom"); } });
  ok(r.status === 503 && r.text === '{"ok":false}', "a check that throws counts as failing");
  r = await run({ env: ENV, fetch: fake(), checks: async () => ({ ok: true }) });
  ok(r.status === 200 && r.text === '{"ok":true}', "all checks healthy -> 200 {ok:true}");
  const t0 = 1e12; let now = t0; const h = createHealthHandler({ env: ENV, fetch: fake(), now: () => now, limit: 3, windowMs: 60000 });
  const codes = []; for (let i = 0; i < 4; i++) codes.push((await h(req())).status);
  now = t0 + 60000; codes.push((await h(req())).status);
  ok(JSON.stringify(codes) === "[200,200,200,429,200]", "per-instance limit: 429 past the limit, reset after the window (" + codes + ")");
  {
    // authenticated requests have their own bucket: 60 anonymous hits never lock out the monitor
    let t = 1e12; const f = fake(); const hh = createHealthHandler({ env: ENV, fetch: f, now: () => t });
    const anon = []; for (let i = 0; i < 61; i++) anon.push((await hh(req())).status);
    ok(anon.slice(0, 60).every((c) => c === 200) && anon[60] === 429, "61 anonymous requests in a minute: the 61st gets 429");
    const authed = await hh(req("/api/health", HEALTH));
    const ab = await authed.json();
    ok(authed.status === 200 && ab.habits && ab.habits.projectRef === REF, `an authenticated request after 60 anonymous ones gets 200 with the detail (got ${authed.status})`);
    ok(f.calls.length === 2, `the anonymous burst made 1 database call (cached) and the authenticated request 1 more (got ${f.calls.length})`);
    const wrong = await hh(req("/api/health", "wrong-secret"));
    ok(wrong.status === 429, "a wrong bearer counts as anonymous (still 429)");
  }
  {
    // N anonymous hits inside the cache window make exactly one RPC call; after the window, one more
    let t = 1e12; const f = fake(); const hh = createHealthHandler({ env: ENV, fetch: f, now: () => t, limit: 1000 });
    const res = await Promise.all(Array.from({ length: 10 }, () => hh(req())));
    for (let i = 0; i < 15; i++) { t += 1000; await hh(req()); }
    ok(res.every((x) => x.status === 200) && f.calls.length === 1, `25 anonymous hits within 30 s (10 at once): exactly 1 RPC call (got ${f.calls.length})`);
    const body = await (await hh(req())).text();
    ok(body === '{"ok":true}', "the cached answer is still exactly {ok}");
    t += 16000; await hh(req());
    ok(f.calls.length === 2, `after 30 s the next anonymous hit asks the database again (got ${f.calls.length})`);
    await hh(req("/api/health", HEALTH)); await hh(req("/api/health", HEALTH));
    ok(f.calls.length === 4, "authenticated requests always ask the database (never the cache)");
    // a failure is cached for anonymous callers too, and an authenticated call refreshes it
    let up = false; const f2 = fake(0, () => up ? new Response(JSON.stringify(healthy()), { status: 200 }) : new Response("{}", { status: 502 }));
    const h2 = createHealthHandler({ env: ENV, fetch: f2, now: () => t });
    ok((await h2(req())).status === 503, "database down: anonymous 503");
    up = true;
    ok((await h2(req())).status === 503, "back up inside the window: anonymous still served from the cache (503)");
    ok((await h2(req("/api/health", HEALTH))).status === 200 && (await h2(req())).status === 200, "an authenticated call refreshes the cache for anonymous callers");
  }
  ok(bearerMatches("Bearer " + HEALTH, HEALTH) && bearerMatches("bearer " + HEALTH, HEALTH) && !bearerMatches("Bearer " + HEALTH + "x", HEALTH) && !bearerMatches(HEALTH, HEALTH) && !bearerMatches("Bearer x", ""), "bearer compare: exact secret only");
}

console.log("5. nothing private in any body");
{
  const bodies = [];
  for (const [path, bearer] of [["/api/health", HEALTH], ["/api/health", null], ["/api/health?simulate=fail", HEALTH]]) bodies.push((await run({ env: ENV, fetch: fake() }, path, bearer)).text);
  bodies.push((await run({ env: { ...ENV, SUPABASE_URL: "not a url" }, fetch: fake() }, "/api/health", HEALTH)).text);
  bodies.push((await run({ env: ENV, fetch: fake(0, () => { throw new Error("connect " + URL0 + " " + SECRET); }) }, "/api/health", HEALTH)).text);
  const all = bodies.join("\n");
  ok(!all.includes("@"), "no '@' (no email)");
  ok(!/endpoint/i.test(all), "no 'endpoint'");
  ok(!all.includes("supabase.co") && !all.includes(URL0), "no 'supabase.co' (no full URL)");
  ok(![SECRET, HEALTH, "sb_secret", "sb_publishable"].some((s) => all.includes(s)), "no key material");
  ok(!/Drink water|habit:/i.test(all) && !all.includes("debug"), "no habit name; unknown status fields dropped");
}

console.log("5b. called the way api/health.mjs calls it: habitsHealth(projectConfig())");
{
  const { projectConfig } = await import("../../api/_lib/env.mjs");
  const f = fake();
  const saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (/SUPABASE_/.test(k)) delete process.env[k];   // nothing to read from env
  try {
    const cfg = projectConfig(ENV);
    const r = await habitsHealth(cfg, { fetch: f });
    ok(f.calls.length === 1 && f.calls[0].url.startsWith(URL0 + "/rest/v1/rpc/habit_ops_status") && r.habits.projectRef === REF && r.ok === true && Array.isArray(r.reasons),
      "habitsHealth(cfg): uses the config's URL and key, returns { ok, reasons, habits } with the project ref (" + JSON.stringify(f.calls.map((c) => c.url)) + ")");
    ok(!!f.calls[0] && JSON.stringify(f.calls[0].init.headers || {}).includes(SECRET), "habitsHealth(cfg): authenticates with the config's secret key");
  } finally { Object.assign(process.env, saved); }
}
console.log("6. docs/ops.md matches the code");
{
  const fs = await import("node:fs");
  const root = new URL("../../", import.meta.url);
  const doc = fs.readFileSync(new URL("docs/ops.md", root), "utf8");
  // the Habits section: '## Habits' or the numbered '## <n>. Habits operations (H11)', up to the next '## ' heading
  const sec = ((doc.split(/^## (?:\d+\. )?Habits[^\n]*$/m)[1] || "").split(/^## /m)[0]);
  ok(sec.length > 0, "docs/ops.md has a Habits section");
  const sql = fs.readFileSync(new URL("supabase/migrations/20261220000900_habits_ops.sql", root), "utf8");
  const mod = fs.readFileSync(new URL("api/_lib/habits-health.mjs", root), "utf8");
  const reasons = new Set([...sql.matchAll(/array_append\(reasons, '([a-z_]+)'\)/g)].map((m) => m[1]));
  for (const m of mod.matchAll(/(?:fail|reasons\.push)\("([a-z_]+)"\)/g)) reasons.add(m[1]);
  ok(reasons.size >= 9, "reasons collected from the SQL and the module (" + [...reasons].join(", ") + ")");
  const missing = [...reasons].filter((r) => !new RegExp("^\\| `" + r + "`", "m").test(sec));
  ok(missing.length === 0, "every reason has a row in the thresholds table" + (missing.length ? " (missing: " + missing.join(", ") + ")" : ""));
  ok(sec.includes("ibuoklisbfeomrtjedui") && /`habits\.environment` \| `production`/.test(sec), "production projectRef and environment are documented");
  ok(sec.includes("supabase/ops/ops_cron_enable.sql") && sec.includes("simulate = true") && sec.includes("disabled_reason = 'push_off'"), "runbook: cleanup schedule file, alert test, push one-off step");
  ok(/260 KB/.test(sec) && /pending H3 client work/.test(sec), "egress budget line (measurement pending H3)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || !pass ? 1 : 0);
