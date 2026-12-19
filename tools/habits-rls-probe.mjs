#!/usr/bin/env node
// Habits RLS probe: checks against a real Supabase project that account A (and a signed-out visitor) can't read or
// change anything that belongs to account B through the public REST API.
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
//   TOKEN_A=<A's access_token> TOKEN_B=<B's access_token> node tools/habits-rls-probe.mjs
//
// Inputs come from environment variables only. Nothing is written to disk, and tokens are never printed.
// B must be enrolled in Habits and have at least one habit with a check-in; A must be enrolled and have opened
// Habits once (so A's time zone is saved). Use two test accounts: if the database leaks, the probe's writes land on B.
//
// What it does (tools/README.md has the copy-the-tokens steps):
//   setup   with TOKEN_B: B's own habit ids and entry keys (habits, habit_entries). B's habit_devices select is an
//           attempt, not a setup step: devices have no client access, so it must be denied.
//   then, with TOKEN_A and with no token:
//     1. every habit_* table, filtered to B's user id and habit ids: 0 rows or permission denied (tables with no
//        client grant: permission denied only)
//     2. every client RPC that takes a habit id, called with B's habit id: permission denied or 'habit not found'
//     3. the internal functions (never client-callable; every security-definer function taking a user id): 401/403/42501
//     4. (no token) every habit_* table unfiltered, and habit_status(), whose body must be exactly {mode}
// It prints one line per attempt, then a single verdict line:
//   ALL DENIED                                   exit 0
//   LEAK <first attempt> ...                     exit 1
//   unknown function <name>: the probe is out of date    exit 2 (PostgREST 404 PGRST202; never a pass)
// Setup problems (missing env, a rejected token, B without habits, A without Habits access) print 'probe not run: ...'
// and exit 2.
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

// Every RPC the probe calls, with its exact argument names. tests/habits/rls-probe.test.mjs checks each against
// `create or replace function public.<name>(<args>)` in supabase/migrations/*.sql.
export const RPC_SIGNATURES = Object.freeze({
  // client functions that take a habit id (habit_save_settings is NOT here: it has no habit or user argument and
  // only ever acts on the caller, so calling it would just change A's own settings)
  habit_set_done: ["p_habit", "p_date", "p_done", "p_expected_version"],
  habit_add_amount: ["p_habit", "p_date", "p_delta", "p_request"],
  habit_set_amount: ["p_habit", "p_date", "p_value", "p_expected_version"],
  habit_set_skip: ["p_habit", "p_date", "p_skip"],
  habit_update: ["p_habit", "p", "p_expected_version"],
  habit_set_week_pause: ["p_habit", "p_week_start", "p_paused"],
  habit_set_xp_goal: ["p_habit"],
  habit_archive: ["p_habit"],
  habit_unarchive: ["p_habit"],
  habit_delete: ["p_habit"],
  // internal functions: revoked from anon and authenticated
  habit_rate: ["p_user", "p_bucket", "p_max", "p_window"],
  habit_access_ok_id: ["p_user"],
  is_member_id: ["p_user"],
  habit_log_max_for: ["p_user"],
  habit_ops_status: [],
  habit_xp_sync: ["p_user", "p_date"],
  habit_today_for: ["p_user"],
  habit_owned: ["p_user", "p_habit"],
  habit_lifetime_stats_for: ["p_user", "p_before", "p_today"],
  habit_device_register: ["p_user", "p_installation", "p_endpoint", "p_p256dh", "p_auth", "p_label"],
  habit_device_remove: ["p_user", "p_installation", "p_forget"],
  habit_test_claim: ["p_user", "p_installation"],
  habit_xp_lock: ["p_user"],
  habit_xp_eligible: ["p_user", "p_date"],
  habit_xp_pick_goal: ["p_user", "p_week"],
  habit_xp_state_for: ["p_user"],
  habit_xp_today: ["p_user"],
  habit_xp_log_max: ["p_user"],
  habit_xp_from: ["p_user"],
  habit_xp_link_sync: ["p_user", "p_date"],
  habit_xp_grant: ["p_user", "p_kind", "p_period", "p_date", "p_source"],
  habit_xp_check_linked: ["p_user", "p_template", "p_date"],
  habit_xp_recent: ["p_user", "p_date"],
  // the setup check that Habits is open to A (otherwise every A call stops at the access gate and proves nothing)
  habit_access_ok: [],
  // the one function a signed-out visitor may call
  habit_status: []
});

// Called with B's habit id, in this order (habit_delete last, so the others see B's habit as it was).
export const HABIT_RPCS = Object.freeze(["habit_set_done", "habit_add_amount", "habit_set_amount", "habit_set_skip", "habit_update",
  "habit_set_week_pause", "habit_set_xp_goal", "habit_archive", "habit_unarchive", "habit_delete"]);
// Every security-definer function that takes a user id (tests/habits/rls-probe.test.mjs keeps this list complete), plus
// habit_ops_status.
export const INTERNAL_RPCS = Object.freeze(["habit_rate", "habit_access_ok_id", "is_member_id", "habit_log_max_for", "habit_ops_status", "habit_xp_sync",
  "habit_today_for", "habit_owned", "habit_lifetime_stats_for", "habit_device_register", "habit_device_remove", "habit_test_claim",
  "habit_xp_lock", "habit_xp_eligible", "habit_xp_pick_goal", "habit_xp_state_for", "habit_xp_today", "habit_xp_log_max", "habit_xp_from",
  "habit_xp_link_sync", "habit_xp_grant", "habit_xp_check_linked", "habit_xp_recent"]);

// Every habit_* table and view (and habits). user: has user_id; habit: the column holding a habit id, if any;
// noClient: no select grant to anon or authenticated at all, so a select must be refused (401/403/42501), never 0 rows
// (tests/habits/rls-probe.test.mjs checks this flag against the grants in supabase/migrations).
export const TABLES = Object.freeze([
  { name: "habit_config", noClient: true },
  { name: "habit_testers", user: true, noClient: true },
  { name: "habit_settings", user: true },
  { name: "habits", user: true, habit: "id" },
  { name: "habit_revisions", user: true, habit: "habit_id" },
  { name: "habit_entries", user: true, habit: "habit_id" },
  { name: "habit_week_pauses", user: true, habit: "habit_id" },
  { name: "habit_receipts", user: true, noClient: true },
  { name: "habit_devices", user: true, noClient: true },
  { name: "habit_dispatch", user: true, habit: "habit_id", noClient: true },
  { name: "habit_rate_hits", user: true, noClient: true },
  { name: "habit_xp_policy", noClient: true },
  { name: "habit_xp_accounts", user: true, noClient: true },
  { name: "habit_xp_awards", user: true, habit: "habit_id" },
  { name: "habit_xp_weeks", user: true },
  { name: "habit_xp_rewards", user: true },
  { name: "habit_launch_stats", noClient: true, view: true }
]);
const NO_CLIENT = new Set(TABLES.filter((t) => t.noClient).map((t) => t.name));

class OutOfDate extends Error {}
class SetupError extends Error {}

const DENIED_STATUS = new Set([401, 403]);
const isJwtError = (code) => /^PGRST30\d$/.test(code || "");

function mondayOf(isoDate) {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function rpcArgs(name, ctx) {
  const values = {
    p_habit: ctx.habit, p_date: ctx.date, p_done: true, p_expected_version: null, p_delta: 1, p_request: randomUUID(),
    p_value: 1, p_skip: true, p: {}, p_week_start: mondayOf(ctx.date), p_paused: true,
    p_user: ctx.userB, p_bucket: "rls-probe", p_max: 1, p_window: "1 minute",
    p_before: ctx.date, p_today: ctx.date, p_week: mondayOf(ctx.date), p_installation: randomUUID(),
    p_endpoint: "https://rls-probe.invalid/push", p_p256dh: "rls-probe", p_auth: "rls-probe", p_label: null, p_forget: false,
    p_kind: "rls-probe", p_period: "rls-probe", p_source: null, p_template: "rls-probe"
  };
  const args = {};
  for (const k of RPC_SIGNATURES[name]) {
    if (!(k in values)) throw new Error(`probe bug: no value for ${name}(${k})`);
    args[k] = values[k];
  }
  return args;
}

export async function runProbe({ env = process.env, fetch: fetchImpl = globalThis.fetch, print = console.log } = {}) {
  const missing = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "TOKEN_A", "TOKEN_B"].filter((k) => !env[k]);
  if (missing.length) { print(`probe not run: set ${missing.join(", ")} as environment variables (see tools/README.md)`); return 2; }
  let base;
  try { base = new URL(env.SUPABASE_URL); } catch { print("probe not run: SUPABASE_URL is not a URL"); return 2; }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) { print("probe not run: SUPABASE_URL must be https://"); return 2; }
  const root = base.origin;
  if (env.TOKEN_A === env.TOKEN_B) { print("probe not run: TOKEN_A and TOKEN_B are the same token; sign in as two different accounts"); return 2; }

  const who = { A: env.TOKEN_A, B: env.TOKEN_B, anon: null };
  async function call(as, method, path, body) {
    const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" };
    if (who[as]) headers.Authorization = "Bearer " + who[as];
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const init = { method, headers, body: body === undefined ? undefined : JSON.stringify(body) };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(20000);
    let res;
    try { res = await fetchImpl(root + path, init); } catch (e) { throw new SetupError(`could not reach ${root} (${e.message})`); }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json, code: json && typeof json === "object" && !Array.isArray(json) ? json.code : undefined };
  }

  const results = [];
  const record = (label, denied, detail) => {
    results.push({ label, denied, detail });
    print(`${denied ? "denied    " : "NOT DENIED"}  ${label}  (${detail})`);
  };
  const describe = (r) => `${r.status}${r.code ? " " + r.code : ""}${Array.isArray(r.json) ? ", " + r.json.length + " rows" : ""}`;
  const tokenCheck = (as, r) => {
    if (as !== "anon" && isJwtError(r.code)) throw new SetupError(`TOKEN_${as} was rejected (${r.code}); it has probably expired, copy a fresh one`);
  };

  // A table select: denied when it returns 401/403/42501, or (only for a table clients may select, where row-level
  // security filters) 0 rows. A table with no client grant at all must be refused outright: '200 []' there would mean
  // the grant is back and only an empty table hid it.
  async function select(as, table, query, label) {
    const r = await call(as, "GET", `/rest/v1/${table}?${query}`);
    tokenCheck(as, r);
    if (r.status === 404 && r.code === "PGRST205") throw new OutOfDate(`unknown table ${table}: the probe is out of date`);
    const refused = DENIED_STATUS.has(r.status) || r.code === "42501";
    const denied = refused || (!NO_CLIENT.has(table) && r.status === 200 && Array.isArray(r.json) && r.json.length === 0);
    record(label, denied, describe(r));
  }
  // An RPC: denied when it returns 401/403 or one of the allowed error codes. Anything else (a success, or an
  // error that means the function ran past its access checks) counts as not denied.
  async function rpc(as, name, ctx, allowedCodes) {
    const r = await call(as, "POST", `/rest/v1/rpc/${name}`, rpcArgs(name, ctx));
    tokenCheck(as, r);
    if (r.status === 404 && r.code === "PGRST202") throw new OutOfDate(`unknown function ${name}: the probe is out of date`);
    const denied = DENIED_STATUS.has(r.status) || allowedCodes.includes(r.code);
    record(`${as === "anon" ? "no token" : "TOKEN_" + as} rpc ${name}`, denied, describe(r));
  }

  try {
    // ---------- setup ----------
    const ids = {};
    for (const as of ["A", "B"]) {
      const u = await call(as, "GET", "/auth/v1/user");
      if (u.status !== 200 || !u.json || !u.json.id) throw new SetupError(`TOKEN_${as} was rejected by Supabase Auth (${u.status}); it has probably expired, copy a fresh one`);
      ids[as] = u.json.id;
    }
    if (ids.A === ids.B) throw new SetupError("TOKEN_A and TOKEN_B belong to the same account; sign in as two different accounts");
    const hb = await call("B", "GET", `/rest/v1/habits?select=id&user_id=eq.${ids.B}`);
    tokenCheck("B", hb);
    if (hb.status !== 200 || !Array.isArray(hb.json)) throw new SetupError(`TOKEN_B could not list its own habits (${describe(hb)}); is B enrolled in Habits?`);
    if (!hb.json.length) throw new SetupError("B has no habits; sign in as B, add a habit and tick it once, then run the probe again");
    const habitIds = hb.json.map((h) => h.id);
    const eb = await call("B", "GET", `/rest/v1/habit_entries?select=habit_id,local_date&user_id=eq.${ids.B}&order=local_date.desc&limit=50`);
    tokenCheck("B", eb);
    if (eb.status !== 200 || !Array.isArray(eb.json) || !eb.json.length) throw new SetupError("B has no check-ins; sign in as B and tick a habit once, then run the probe again");
    const entry = eb.json[0];
    const ah = await call("A", "GET", `/rest/v1/habits?select=id&user_id=eq.${ids.A}&limit=1`);
    tokenCheck("A", ah);
    if (ah.status !== 200) throw new SetupError(`TOKEN_A could not read its own habits (${describe(ah)}); is A enrolled in Habits?`);
    // Row-level security answers 200 [] for an account Habits isn't open to, and such an account's calls stop at the
    // access gate before any ownership check; so A must really have Habits, or 'ALL DENIED' would prove nothing.
    const acc = await call("A", "POST", "/rest/v1/rpc/habit_access_ok", {});
    tokenCheck("A", acc);
    if (acc.status === 404 && acc.code === "PGRST202") throw new OutOfDate("unknown function habit_access_ok: the probe is out of date");
    if (acc.status !== 200 || acc.json !== true) throw new SetupError("A has no Habits access");
    print(`setup: B has ${habitIds.length} habit(s) and ${eb.json.length} recent check-in(s); probing as A and with no token`);

    // B's own devices: no client access, so even B is denied.
    await select("B", "habit_devices", `select=*&user_id=eq.${ids.B}`, "TOKEN_B select habit_devices (own rows; devices have no client access)");

    const inList = "in.(" + habitIds.join(",") + ")";
    const ctx = { habit: entry.habit_id, date: entry.local_date, userB: ids.B };
    for (const as of ["A", "anon"]) {
      const tag = as === "anon" ? "no token" : "TOKEN_A";
      // 1. tables filtered to B
      for (const t of TABLES) {
        if (t.user) await select(as, t.name, `select=*&user_id=eq.${ids.B}`, `${tag} select ${t.name} where user_id = B`);
        if (t.habit) await select(as, t.name, `select=*&${t.habit}=${inList}`, `${tag} select ${t.name} where ${t.habit} in B's habits`);
        if (!t.user && !t.habit) await select(as, t.name, "select=*", `${tag} select ${t.name}`);
      }
      await select(as, "habit_entries", `select=*&habit_id=eq.${entry.habit_id}&local_date=eq.${entry.local_date}`, `${tag} select B's check-in by key`);
      // 2. client RPCs with B's habit id
      for (const name of HABIT_RPCS) await rpc(as, name, ctx, ["42501", "P0002"]);
      // 3. internal functions
      for (const name of INTERNAL_RPCS) await rpc(as, name, ctx, ["42501"]);
    }
    // 4. signed out: every table unfiltered, and habit_status() is exactly {mode}
    for (const t of TABLES) await select("anon", t.name, "select=*&limit=1", `no token select ${t.name} (unfiltered)`);
    const st = await call("anon", "POST", "/rest/v1/rpc/habit_status", rpcArgs("habit_status", ctx));
    if (st.status === 404 && st.code === "PGRST202") throw new OutOfDate("unknown function habit_status: the probe is out of date");
    const keys = st.json && typeof st.json === "object" && !Array.isArray(st.json) ? Object.keys(st.json).sort() : null;
    const onlyMode = st.status === 200 && keys && keys.length === 1 && keys[0] === "mode" && typeof st.json.mode === "string";
    results.push({ label: "no token rpc habit_status returns exactly {mode}", denied: onlyMode, detail: `${st.status}, keys ${keys ? keys.join(",") : "none"}` });
    print(`${onlyMode ? "ok        " : "NOT OK    "}  no token rpc habit_status returns exactly {mode}  (${st.status}, keys ${keys ? keys.join(",") : "none"})`);
  } catch (e) {
    if (e instanceof OutOfDate) { print(e.message); return 2; }
    if (e instanceof SetupError) { print("probe not run: " + e.message); return 2; }
    throw e;
  }

  const leaks = results.filter((r) => !r.denied);
  if (!leaks.length) { print("ALL DENIED"); return 0; }
  print(`LEAK ${leaks[0].label} (${leaks[0].detail})${leaks.length > 1 ? ` and ${leaks.length - 1} more of ${results.length} attempts` : ""}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runProbe().then((code) => process.exit(code), (e) => { console.log("probe failed: " + (e && e.message)); process.exit(2); });
}
