// Tests for tools/habits-rls-probe.mjs: a fake Supabase (no database, no network) answers the probe's requests, and
// the probe's RPC names and argument names are checked against the production migrations.
//   node tests/habits/rls-probe.test.mjs
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runProbe, RPC_SIGNATURES, HABIT_RPCS, INTERNAL_RPCS, TABLES } from "../../tools/habits-rls-probe.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PROBE = path.join(ROOT, "tools", "habits-rls-probe.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// ---------- the fake Supabase ----------
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";
const HB = "bbbbbbbb-1111-4000-8000-0000000000b1";
const TOKEN_A = "token-a-secret-value-xyz", TOKEN_B = "token-b-secret-value-xyz";
const CLIENT_TABLES = new Set(["habit_settings", "habits", "habit_revisions", "habit_entries", "habit_week_pauses", "habit_xp_awards", "habit_xp_weeks", "habit_xp_rewards"]);
const ENV = { SUPABASE_URL: "https://probe.supabase.test", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", TOKEN_A, TOKEN_B };

// A Supabase that denies everything the way the real one does. `override(req)` may return a response to change it.
function supabase(override = () => null) {
  const log = [];
  const handle = (method, url, headers, bodyText) => {
    const u = new URL(url);
    const auth = headers.authorization || headers.Authorization || "";
    const as = auth === "Bearer " + TOKEN_A ? "A" : auth === "Bearer " + TOKEN_B ? "B" : auth ? "bad" : "anon";
    const body = bodyText ? JSON.parse(bodyText) : undefined;
    const req = { method, path: u.pathname, query: u.searchParams, as, body };
    log.push(req);
    const o = override(req);
    if (o) return o;
    const denied = as === "anon" ? { status: 401, json: { code: "42501", message: "permission denied" } } : { status: 403, json: { code: "42501", message: "permission denied" } };
    if (u.pathname === "/auth/v1/user") return as === "A" ? { status: 200, json: { id: A } } : as === "B" ? { status: 200, json: { id: B } } : { status: 401, json: {} };
    const t = u.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (t && method === "GET") {
      if (as === "anon" || !CLIENT_TABLES.has(t[1])) return denied;
      const own = (as === "A" && u.searchParams.get("user_id") === "eq." + A) || (as === "B" && u.searchParams.get("user_id") === "eq." + B);
      if (as === "B" && own && t[1] === "habits") return { status: 200, json: [{ id: HB }] };
      if (as === "B" && own && t[1] === "habit_entries") return { status: 200, json: [{ habit_id: HB, local_date: "2026-12-16" }] };
      return { status: 200, json: [] };                                  // RLS: nothing of anyone else's
    }
    const r = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (r && method === "POST") {
      if (r[1] === "habit_status" && as === "anon") return { status: 200, json: { mode: "testers" } };
      if (r[1] === "habit_access_ok" && (as === "A" || as === "B")) return { status: 200, json: true };
      if (r[1] === "habit_save_settings" && as !== "anon") return { status: 200, json: { time_zone: "UTC" } };   // would "succeed"
      if (as === "anon" || INTERNAL_RPCS.includes(r[1])) return denied;
      return { status: 500, json: { code: "P0002", message: "habit not found" } };
    }
    return { status: 404, json: { code: "PGRST000" } };
  };
  const fetch = async (url, init = {}) => {
    const res = handle(init.method || "GET", url, init.headers || {}, init.body);
    return { status: res.status, text: async () => JSON.stringify(res.json) };
  };
  return { fetch, log, handle };
}

async function run(override, env = ENV) {
  const fake = supabase(override);
  const lines = [];
  const code = await runProbe({ env, fetch: fake.fetch, print: (l) => lines.push(l) });
  return { code, lines, out: lines.join("\n"), log: fake.log };
}
const last = (r) => r.lines[r.lines.length - 1];

// ---------- behaviour ----------
console.log("probe behaviour");
{
  const r = await run();
  ok(r.code === 0 && last(r) === "ALL DENIED", `deny-all: last line 'ALL DENIED', exit 0 (got exit ${r.code}, '${last(r)}')`);
  const dev = r.log.find((q) => q.as === "B" && q.path === "/rest/v1/habit_devices");
  ok(dev && /denied/.test(r.lines.find((l) => l.includes("TOKEN_B select habit_devices")) || ""), "the TOKEN_B habit_devices select is made and recorded as a denied attempt (403 42501)");
  ok(r.log.every((q) => !q.path.endsWith("/habit_save_settings")), "habit_save_settings is never called (it acts only on the caller)");
  ok(!r.out.includes(TOKEN_A) && !r.out.includes(TOKEN_B), "the output never contains a token");
  for (const as of ["A", "anon"]) {
    const called = new Set(r.log.filter((q) => q.as === as && q.path.startsWith("/rest/v1/rpc/")).map((q) => q.path.slice(13)));
    ok([...HABIT_RPCS, ...INTERNAL_RPCS].every((n) => called.has(n)), `${as === "anon" ? "no token" : "TOKEN_A"}: every habit RPC and internal function is called`);
    const tables = new Set(r.log.filter((q) => q.as === as && q.method === "GET" && /^\/rest\/v1\/\w+$/.test(q.path)).map((q) => q.path.slice(9)));
    ok(TABLES.every((t) => tables.has(t.name)), `${as === "anon" ? "no token" : "TOKEN_A"}: every habit_* table is selected`);
  }
  const habitCalls = r.log.filter((q) => q.as === "A" && HABIT_RPCS.includes(q.path.slice(13)));
  ok(habitCalls.length === HABIT_RPCS.length && habitCalls.every((q) => q.body.p_habit === HB), "every habit RPC gets B's habit id");
  ok(r.log.filter((q) => q.path.startsWith("/rest/v1/rpc/")).every((q) => JSON.stringify(Object.keys(q.body)) === JSON.stringify(RPC_SIGNATURES[q.path.slice(13)])),
    "every RPC request body has exactly the argument names in RPC_SIGNATURES");
  const tableSelects = r.log.filter((q) => q.as === "A" && q.method === "GET" && q.path.startsWith("/rest/v1/") && !q.path.includes("/rpc/"));
  ok(tableSelects.every((q) => q.query.get("user_id") === "eq." + B || /^(eq|in)\.\(?bbbbbbbb-1111/.test(q.query.get("id") || q.query.get("habit_id") || "") || !TABLES.find((t) => t.name === q.path.slice(9)).user && !TABLES.find((t) => t.name === q.path.slice(9)).habit || q.query.get("user_id") === "eq." + A),
    "TOKEN_A table selects are filtered to B's user id or habit ids (apart from A's own setup check)");
  const del = r.log.findIndex((q) => q.as === "A" && q.path.endsWith("/habit_delete"));
  ok(r.log.filter((q) => q.as === "A" && HABIT_RPCS.includes(q.path.slice(13))).pop() === r.log[del], "habit_delete is the last habit RPC (the others see B's habit first)");
}
{
  const r = await run((q) => q.as === "A" && q.path === "/rest/v1/habit_entries" && q.query.get("user_id") === "eq." + B ? { status: 200, json: [{ habit_id: HB, local_date: "2026-12-16", value: 1 }] } : null);
  ok(r.code === 1 && !r.out.includes("ALL DENIED") && /^LEAK TOKEN_A select habit_entries where user_id = B/.test(last(r)), `one leaked row: LEAK line, no 'ALL DENIED', exit 1 (got exit ${r.code}, '${last(r)}')`);
}
{
  const r = await run((q) => q.as === "B" && q.path === "/rest/v1/habit_devices" ? { status: 200, json: [{ id: "d1", endpoint: "https://push.example/x" }] } : null);
  ok(r.code === 1 && /^LEAK TOKEN_B select habit_devices/.test(last(r)), "B able to read its own habit_devices: LEAK, exit 1");
}
{
  const r = await run((q) => q.as === "B" && q.path === "/rest/v1/habit_devices" ? { status: 200, json: [] } : null);
  ok(r.code === 1 && /^LEAK TOKEN_B select habit_devices/.test(last(r)), "B's habit_devices select answering 200 [] is a LEAK (no client grant: only 401/403/42501 is denied)");
}
{
  const r = await run((q) => q.as === "A" && q.path === "/rest/v1/habit_xp_accounts" ? { status: 200, json: [] } : null);
  ok(r.code === 1 && /^LEAK TOKEN_A select habit_xp_accounts/.test(last(r)), "a no-grant table (habit_xp_accounts) answering A with 200 [] is a LEAK");
  const r2 = await run((q) => q.as === "anon" && q.path === "/rest/v1/habit_launch_stats" ? { status: 200, json: [] } : null);
  ok(r2.code === 1 && /LEAK no token select habit_launch_stats/.test(last(r2)), "the habit_launch_stats view answering a signed-out visitor with 200 [] is a LEAK");
  const r3 = await run((q) => q.as === "A" && q.path === "/rest/v1/habit_entries" && q.query.get("user_id") === "eq." + B ? { status: 200, json: [] } : null);
  ok(r3.code === 0, "a client table (habit_entries) answering A with 200 [] for B's rows is still denied (row-level security)");
}
{
  const r = await run((q) => q.as === "A" && q.path.endsWith("/habit_xp_log_max") ? { status: 200, json: "2026-12-16" } : null);
  ok(r.code === 1 && /^LEAK TOKEN_A rpc habit_xp_log_max/.test(last(r)), "habit_xp_log_max is probed: a result for A is a LEAK");
  const r2 = await run((q) => q.as === "anon" && q.path.endsWith("/habit_lifetime_stats_for") ? { status: 200, json: {} } : null);
  ok(r2.code === 1 && /LEAK no token rpc habit_lifetime_stats_for/.test(last(r2)), "habit_lifetime_stats_for is probed: a result with no token is a LEAK");
}
{
  const r = await run((q) => q.as === "A" && q.path.endsWith("/habit_set_skip") ? { status: 200, json: { ok: true } } : null);
  ok(r.code === 1 && /^LEAK TOKEN_A rpc habit_set_skip/.test(last(r)), "an RPC that succeeds on B's habit: LEAK, exit 1");
}
{
  const r = await run((q) => q.as === "A" && q.path.endsWith("/habit_update") ? { status: 400, json: { code: "22023", message: "time zone not set" } } : null);
  ok(r.code === 1, "an RPC error that isn't permission denied or 'habit not found' is not counted as denied");
}
{
  const r = await run((q) => q.as === "A" && q.path.endsWith("/habit_xp_sync") ? { status: 500, json: { code: "P0002", message: "x" } } : null);
  ok(r.code === 1 && /^LEAK TOKEN_A rpc habit_xp_sync/.test(last(r)), "an internal function that runs (P0002 from its body) is a LEAK: internal ones accept only 401/403/42501");
}
{
  const r = await run((q) => q.as === "anon" && q.path.endsWith("/habit_status") ? { status: 200, json: { mode: "testers", extra: 1 } } : null);
  ok(r.code === 1 && !r.out.includes("ALL DENIED") && /^LEAK no token rpc habit_status/.test(last(r)), `anon habit_status {mode, extra}: LEAK, exit 1 (got '${last(r)}')`);
}
{
  const r = await run((q) => q.as === "anon" && q.path.endsWith("/habit_status") ? { status: 401, json: { code: "42501" } } : null);
  ok(r.code === 1, "anon habit_status denied (the app couldn't tell the mode): not 'ALL DENIED'");
}
{
  const r = await run((q) => q.path.endsWith("/habit_set_week_pause") ? { status: 404, json: { code: "PGRST202", message: "Could not find the function" } } : null);
  ok(r.code === 2 && last(r) === "unknown function habit_set_week_pause: the probe is out of date" && !r.out.includes("ALL DENIED") && !r.out.includes("LEAK"),
    `404 PGRST202 for habit_set_week_pause: 'unknown function habit_set_week_pause', exit 2 (got exit ${r.code}, '${last(r)}')`);
  ok(!r.log.some((q) => q.path.endsWith("/habit_set_xp_goal")), "the probe stops at once on an unknown function");
}
{
  const r = await run((q) => q.as === "A" && q.path.startsWith("/rest/v1/") ? { status: 401, json: { code: "PGRST301", message: "JWT expired" } } : null);
  ok(r.code === 2 && /^probe not run: TOKEN_A was rejected/.test(last(r)) && !r.out.includes("ALL DENIED"), "an expired TOKEN_A (401 PGRST301) is a setup error, never 'ALL DENIED'");
}
{
  const r = await run((q) => q.path === "/auth/v1/user" && q.as === "B" ? { status: 401, json: { msg: "invalid JWT" } } : null);
  ok(r.code === 2 && /TOKEN_B was rejected by Supabase Auth/.test(last(r)), "a TOKEN_B that Supabase Auth rejects: exit 2");
}
{
  const r = await run((q) => q.path === "/auth/v1/user" ? { status: 200, json: { id: A } } : null);
  ok(r.code === 2 && /same account/.test(last(r)), "two tokens for one account: exit 2");
}
{
  const r = await run((q) => q.as === "B" && q.path === "/rest/v1/habits" ? { status: 200, json: [] } : null);
  ok(r.code === 2 && /B has no habits/.test(last(r)) && !r.out.includes("ALL DENIED"), "B without habits: exit 2 (nothing to probe), never 'ALL DENIED'");
}
{
  const r = await run((q) => q.as === "A" && q.path === "/rest/v1/rpc/habit_access_ok" ? { status: 200, json: false } : null);
  ok(r.code === 2 && last(r) === "probe not run: A has no Habits access" && !r.out.includes("ALL DENIED"),
    `A without Habits access (habit_access_ok false): 'probe not run: A has no Habits access', exit 2 (got exit ${r.code}, '${last(r)}')`);
  ok(!r.log.some((q) => q.as === "A" && q.path.endsWith("/habit_set_done")), "nothing is probed when A has no Habits access");
  const r2 = await run((q) => q.as === "A" && q.path === "/rest/v1/rpc/habit_access_ok" ? { status: 403, json: { code: "42501" } } : null);
  ok(r2.code === 2 && last(r2) === "probe not run: A has no Habits access", "habit_access_ok refused for A: exit 2, never 'ALL DENIED'");
  const r3 = await run();
  ok(r3.log.some((q) => q.as === "A" && q.method === "POST" && q.path === "/rest/v1/rpc/habit_access_ok"), "setup asks habit_access_ok as A");
}
{
  const r = await run(null, { ...ENV, TOKEN_B: "" });
  ok(r.code === 2 && /set TOKEN_B/.test(last(r)) && r.log.length === 0, "missing TOKEN_B: exit 2 before any request");
  const r2 = await run(null, { ...ENV, SUPABASE_URL: "http://probe.supabase.test" });
  ok(r2.code === 2 && /https/.test(last(r2)), "a plain-http SUPABASE_URL is refused (tokens would travel in clear)");
}

// ---------- the real command, env only ----------
console.log("the command");
{
  const src = readFileSync(PROBE, "utf8");
  ok(!/from\s+["']node:fs["']|require\(["'](node:)?fs["']\)|writeFile|appendFile|createWriteStream/.test(src), "the probe never imports fs or writes a file (tokens stay off disk)");
  ok(!/process\.argv\[[2-9]\]/.test(src), "the probe takes no command-line arguments (tokens never land in shell history)");
  ok(readFileSync(path.join(ROOT, ".vercelignore"), "utf8").split("\n").some((l) => /^\/?tools\/?\s*$/.test(l)), ".vercelignore keeps tools/ (the probe is never deployed)");
  const fake = supabase();
  const server = createServer((req, res) => {
    let data = ""; req.on("data", (c) => { data += c; });
    req.on("end", () => {
      const out = fake.handle(req.method, "http://127.0.0.1" + req.url, req.headers, data);
      res.writeHead(out.status, { "content-type": "application/json" }); res.end(JSON.stringify(out.json));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const env = { PATH: process.env.PATH, SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", TOKEN_A, TOKEN_B };
  const res = await new Promise((resolve) => {
    import("node:child_process").then(({ spawn }) => {
      const p = spawn(process.execPath, [PROBE], { env, cwd: ROOT });
      let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
      p.on("close", (code) => resolve({ code, out }));
    });
  });
  server.close();
  ok(res.code === 0 && res.out.trim().split("\n").pop() === "ALL DENIED", `node tools/habits-rls-probe.mjs with env vars only: 'ALL DENIED', exit 0 (got ${res.code})`);
  const none = spawnSync(process.execPath, [PROBE], { env: { PATH: process.env.PATH }, encoding: "utf8" });
  ok(none.status === 2 && /probe not run: set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TOKEN_A, TOKEN_B/.test(none.stdout), "with no env vars: exit 2 naming them");
}

// ---------- signatures against supabase/migrations (production files only) ----------
console.log("signatures");

// Functions another branch adds to supabase/migrations: while one is absent it is skipped here; once present, it must
// have exactly this signature. Empty now that every function the probe names is in the migrations.
const PENDING = {};
ok(Object.keys(PENDING).length === 0, "PENDING is empty: every function the probe calls gets the full signature check");

// The last definition of each public function, in migration order, unless a later `drop function` removed it.
function parseMigrations() {
  const dir = path.join(ROOT, "supabase", "migrations");
  const defs = new Map();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(path.join(dir, f), "utf8").replace(/--[^\n]*/g, "");
    const re = /\b(create\s+(?:or\s+replace\s+)?function|drop\s+function\s+(?:if\s+exists\s+)?)\s*public\.(\w+)\s*\(/gi;
    let m;
    while ((m = re.exec(sql))) {
      let depth = 1, i = re.lastIndex;
      for (; i < sql.length && depth; i++) { if (sql[i] === "(") depth++; else if (sql[i] === ")") depth--; }
      const inner = sql.slice(re.lastIndex, i - 1);
      if (/^drop/i.test(m[1])) { defs.delete(m[2]); continue; }
      const parts = []; let d = 0, cur = "";
      for (const ch of inner) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && d === 0) { parts.push(cur); cur = ""; } else cur += ch; }
      if (cur.trim()) parts.push(cur);
      const head = sql.slice(i, sql.indexOf("$$", i));
      defs.set(m[2], { file: f, args: parts.map((p) => p.trim().split(/\s+/)[0].toLowerCase()),
        types: parts.map((p) => (p.trim().split(/\s+/)[1] || "").toLowerCase()), definer: /security\s+definer/i.test(head) });
    }
  }
  return defs;
}
const defs = parseMigrations();
ok(defs.size > 50 && defs.has("habit_set_done") && !readdirSync(path.join(ROOT, "supabase", "migrations")).some((f) => f.includes("staging")), `parsed ${defs.size} public functions from supabase/migrations (no staging files)`);
ok(JSON.stringify(defs.get("habit_dispatch_claim")?.args) === JSON.stringify(["p_now", "p_limit", "p_lease_seconds"]), "the parser handles defaults with parentheses (habit_dispatch_claim)");

for (const [name, args] of Object.entries(RPC_SIGNATURES)) {
  const d = defs.get(name);
  if (name in PENDING) {
    ok(JSON.stringify(PENDING[name]) === JSON.stringify(args), `PENDING ${name}(${PENDING[name].join(", ")}) matches the probe`);
    if (!d) { console.log(`  note  PENDING ${name}: not in supabase/migrations yet (added by another branch)`); continue; }
    ok(JSON.stringify(d.args) === JSON.stringify(PENDING[name]), `PENDING ${name} is now in ${d.file} with (${d.args.join(", ")}): must be (${PENDING[name].join(", ")})`);
    console.log(`  note  PENDING ${name} is in supabase/migrations now: remove it from PENDING`);
  }
  ok(d && JSON.stringify(d.args) === JSON.stringify(args), `${name}(${args.join(", ")}) matches ${d ? `${d.file}: ${name}(${d.args.join(", ")})` : "nothing in supabase/migrations"}`);
}

// The probe covers every client function that takes a habit id, and its internal ones really are closed to clients.
const ops = readFileSync(path.join(ROOT, "supabase", "migrations", "20261220000900_habits_ops.sql"), "utf8");
const clientBlock = (ops.match(/-- BEGIN client_functions([\s\S]*?)-- END client_functions/) || [])[1] || "";
const anonBlock = (ops.match(/anon_list text\[\] := array\[([^\]]*)\]/) || [])[1] || "";
const clientNames = [...clientBlock.matchAll(/'public\.(\w+)\(/g)].map((m) => m[1]);
ok(clientNames.length >= 10, `read ${clientNames.length} client functions from the closing grant block`);
const withHabit = clientNames.filter((n) => defs.get(n)?.args.includes("p_habit"));
ok(withHabit.every((n) => HABIT_RPCS.includes(n)), `every client function taking p_habit is probed (${withHabit.join(", ")})`);
ok(INTERNAL_RPCS.every((n) => !clientNames.includes(n) && !anonBlock.includes(`public.${n}(`)), "no internal function the probe expects to be denied is on the client or anon grant list");
ok(!HABIT_RPCS.includes("habit_save_settings") && !("habit_save_settings" in RPC_SIGNATURES), "habit_save_settings is not in the probe's lists");
ok(anonBlock.trim() === "'public.habit_status()'", "anon may call exactly habit_status() (the probe's anon expectations)");

// Every security-definer function that takes a user id and isn't client-callable is probed as an internal function.
const userKeyed = [...defs].filter(([n, d]) => d.definer && d.args.some((a, i) => /^(p_)?(user|user_id|u)$/.test(a) && d.types[i] === "uuid") &&
  !clientNames.includes(n) && !anonBlock.includes(`public.${n}(`)).map(([n]) => n);
ok(userKeyed.length >= 20 && userKeyed.includes("habit_lifetime_stats_for") && userKeyed.includes("habit_xp_log_max"), `found ${userKeyed.length} security-definer functions taking a user id`);
const unprobed = userKeyed.filter((n) => !INTERNAL_RPCS.includes(n));
ok(!unprobed.length, `every security-definer function taking a user id is in INTERNAL_RPCS (missing: ${unprobed.join(", ") || "none"})`);

// Every habit_* table and view in the migrations is probed.
const tablesInMigrations = new Set();
const allSql = readdirSync(path.join(ROOT, "supabase", "migrations")).filter((n) => n.endsWith(".sql")).sort()
  .map((f) => readFileSync(path.join(ROOT, "supabase", "migrations", f), "utf8").replace(/--[^\n]*/g, "")).join("\n");
for (const m of allSql.matchAll(/create (?:table if not exists|or replace view) public\.(habits|habit_\w+)\s*(?:\(|as\b)/g)) tablesInMigrations.add(m[1]);
const probed = new Set(TABLES.map((t) => t.name));
ok(tablesInMigrations.size >= 15 && [...tablesInMigrations].every((t) => probed.has(t)), `every habit table in supabase/migrations is probed (${[...tablesInMigrations].filter((t) => !probed.has(t)).join(", ") || "none missing"})`);
ok([...probed].every((t) => tablesInMigrations.has(t)), "every table the probe selects exists in supabase/migrations");

// noClient matches the grants: a table flagged noClient has no grant to anon or authenticated and is revoked from both
// (Supabase's default privileges would otherwise give clients everything); every other table is granted select.
const names = (list) => [...list.matchAll(/public\.(\w+)/g)].map((m) => m[1]);
const granted = new Set(), revoked = new Set();
for (const m of allSql.matchAll(/\bgrant\s+([\w\s,]+?)\s+on\s+(?!function\b)(?:table\s+)?([^;]*?)\s+to\s+([^;]*);/gi)) {
  if (/\b(anon|authenticated|public)\b/i.test(m[3])) names(m[2]).forEach((n) => granted.add(n));
}
for (const m of allSql.matchAll(/\brevoke\s+[\w\s,]+?\s+on\s+(?!function\b)(?:table\s+)?([^;]*?)\s+from\s+([^;]*);/gi)) {
  if (/\banon\b/i.test(m[2]) && /\bauthenticated\b/i.test(m[2])) names(m[1]).forEach((n) => revoked.add(n));
}
for (const t of TABLES) {
  if (t.noClient) ok(!granted.has(t.name) && revoked.has(t.name), `${t.name} is flagged noClient: no client grant in supabase/migrations, and revoked from anon and authenticated`);
  else ok(granted.has(t.name), `${t.name} is not flagged noClient: it has a client select grant in supabase/migrations`);
}
ok(TABLES.filter((t) => t.noClient).length >= 9, "the tables with no client grant are flagged (" + TABLES.filter((t) => t.noClient).map((t) => t.name).join(", ") + ")");

console.log(`\nrls-probe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
