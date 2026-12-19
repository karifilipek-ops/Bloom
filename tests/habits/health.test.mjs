// The Habits block of GET /api/health (api/_lib/habits-health.mjs), with a fake fetch standing in for PostgREST
// (nothing leaves this machine). api/health.mjs (X4) calls habitsHealth(cfg) and puts the result in its authenticated
// detail; this file tests habitsHealth directly (tests/ops/api.test.mjs tests it through api/health.mjs on a real
// database).
//   node tests/habits/health.test.mjs
const { habitsHealth, projectRefOf } = await import("../../api/_lib/habits-health.mjs");

const SECRET = "sb_secret_test_health_service_key_value";
const REF = "abcdefghij0123456789";
const URL0 = "https://" + REF + ".supabase.co";
const ENV = { SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPABASE_SECRET_KEY: SECRET };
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
const H = (opts) => habitsHealth(opts);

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
  let r = await H({ env: ENV, fetch: fake(200, unmarked) });
  ok(r.ok === false && r.habits.environment === null && r.habits.reasons.includes("environment_unmarked"), "environment null + environment_unmarked -> not ok");
  r = await H({ env: ENV, fetch: fake(200, { ...healthy(), environment: null, reasons: [] }) });
  ok(r.ok === false && r.habits.reasons.includes("environment_unmarked"), "environment null without the reason still -> environment_unmarked");
  const backlog = { ...healthy(), push_enabled: true, push: { backlog: 300, failed_24h: 0, expired_24h: 0 }, reasons: ["backlog"], ok: false };
  r = await H({ env: ENV, fetch: fake(200, backlog) });
  ok(r.ok === false && r.habits.reasons.includes("backlog") && r.habits.push.backlog === 300 && r.habits.push_enabled === true, "300 overdue dispatch rows with push on -> 'backlog'");
  const old = new Date(Date.now() - 27 * 3600e3).toISOString();
  const cleanup = { ...healthy(), cleanup: { scheduled: true, last_run: old, last_success: old }, reasons: ["cleanup"], ok: false };
  r = await H({ env: ENV, fetch: fake(200, cleanup) });
  ok(r.ok === false && r.reasons.includes("cleanup"), "cleanup last run older than 26 h -> 'cleanup'");
  const nojob = { ...healthy(), cleanup: { scheduled: false, last_run: null, last_success: null }, reasons: ["cleanup_not_scheduled"], ok: false };
  r = await H({ env: ENV, fetch: fake(200, nojob) });
  ok(r.ok === false && r.reasons.includes("cleanup_not_scheduled"), "missing job -> 'cleanup_not_scheduled'");
}

console.log("3. unreachable database");
{
  let h = await habitsHealth({ env: ENV, fetch: fake(0, () => { throw new TypeError("fetch failed"); }) });
  ok(h.ok === false && h.reasons.includes("unreachable") && h.habits.projectRef === REF, "network error -> 'unreachable' (projectRef still reported)");
  h = await habitsHealth({ env: ENV, fetch: fake(503, { message: "upstream" }) });
  ok(h.ok === false && h.reasons.includes("unreachable"), "5xx -> 'unreachable'");
  h = await habitsHealth({ env: ENV, fetch: fake(0, () => new Response("<html>", { status: 200 })) });
  ok(h.ok === false && h.reasons.includes("unreachable"), "non-JSON answer -> 'unreachable'");
}

console.log("4. the block api/health.mjs puts under 'habits'");
{
  const r = await H({ env: ENV, fetch: fake() });
  ok(r.ok === true && r.habits.projectRef === REF && r.habits.environment === "production" && r.habits.mode === "off", "habits.projectRef, environment, mode");
  ok(Array.isArray(r.habits.reasons) && r.habits.reasons.length === 0 && r.habits.push_enabled === false && r.habits.table_rows.habit_entries === 40, "reasons, push_enabled and the status counts");
}

console.log("5. nothing private in any body");
{
  const bodies = [];
  bodies.push(JSON.stringify(await H({ env: ENV, fetch: fake() })));
  bodies.push(JSON.stringify(await H({ env: { ...ENV, SUPABASE_URL: "not a url" }, fetch: fake() })));
  bodies.push(JSON.stringify(await H({ env: ENV, fetch: fake(0, () => { throw new Error("connect " + URL0 + " " + SECRET); }) })));
  const all = bodies.join("\n");
  ok(!all.includes("@"), "no '@' (no email)");
  ok(!/endpoint/i.test(all), "no 'endpoint'");
  ok(!all.includes("supabase.co") && !all.includes(URL0), "no 'supabase.co' (no full URL)");
  ok(![SECRET, "sb_secret", "sb_publishable"].some((s) => all.includes(s)), "no key material");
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
  const measured = (sec.match(/Measured: \*\*(\d+) KB\*\*/) || [])[1];
  ok(/260 KB/.test(sec) && measured && +measured <= 260 && !/pending H3 client work/.test(sec), "egress budget line and the measured cold open (" + measured + " KB, within 260 KB)");
  ok(!/createHealthHandler|60 unauthenticated|30 seconds old|\{"ok":false,"reasons":\["simulated"\]\} with or without/.test(sec) && /authenticated detail/.test(sec),
    "the Habits section describes only the habits block inside api/health.mjs's authenticated detail (no handler of its own: no rate limit, cache or simulate)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || !pass ? 1 : 0);
