// Members test harness (tests/members.browser.js): a fake member on a stand-in staging database. No network, synthetic data only.
const PG = require("./lib/postgrest-fake"), { failurePlan } = PG;
const { randomUUID } = require("crypto"), HL = require("../assets/js/habits/logic.js");
const BASE = process.env.BASE || "http://localhost:8765", SB = "https://bmreview.supabase.co", STAGING_KEY = "sb-bmreview-auth-token";
// the policy version every consent write stores (assets/js/legal.js is its one source)
const POLICY_VERSION = /POLICY_VERSION:\s*"([^"]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "..", "assets/js/legal.js"), "utf8"))[1];
// health tables the harness serves (the consent trigger's list, less the photo tables: those live on
// tests/fake-supabase.js, F12); profiles count only when a weight-goal column is set
const HEALTH = ["saved_results", "weight_log", "body_measurements", "habits"], GOAL_COLS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high"];
// The consent trigger's rule, in small (supabase/migrations/20261220000200_consent.sql): does writing these rows need
// consent? Health tables: every insert and every edit (PATCH), except an insert into saved_results of a client_id
// this account already has (an idempotent retry). profiles: only a weight-goal column set to a new non-null value
// (an unchanged value or clearing passes). rows: the table's current rows; uid: the caller.
function needsConsent(t, method, list, rows, uid) {
  const same = (a, b) => (a == null || b == null ? a == b : (isFinite(a) && isFinite(b) ? +a === +b : String(a) === String(b)));
  if (t === "profiles") {
    const cur = (rows || []).find((r) => r.user_id === uid) || {};
    return list.some((x) => x && GOAL_COLS.some((k) => x[k] != null && !same(x[k], cur[k])));
  }
  if (!HEALTH.includes(t)) return false;
  if (method === "POST" && t === "saved_results") return list.some((x) => !(x && x.client_id && (rows || []).some((r) => r.user_id === uid && r.client_id === x.client_id)));
  return true;
}
// live: true (H7) puts the page on the live site: www.bodymath.io served from BASE, /api/habits/env answering like
// HABITS_MODE=live ({enabled, live}; env: null answers 404 like HABITS_MODE=off), the production project's URL answered
// by the stand-in, and layout.js with ACCOUNTS_LIVE flipped on (accountsLive: false keeps it off).
const LIVE_BASE = "https://www.bodymath.io", PROD_SB = "https://ibuoklisbfeomrtjedui.supabase.co", PROD_KEY = "sb-ibuoklisbfeomrtjedui-auth-token";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);
// ttl: seconds the token lives (default 36000, 10 h); o.tokenTtl sets it, e.g. 72 h for page.clock tests set late in the day
function sessionFor(uid, email, provider, ttl) {
  const now = Math.floor(Date.now() / 1000), life = ttl || 36000;
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: uid, exp: now + life, iat: now, role: "authenticated", aud: "authenticated", email }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: life, expires_at: now + life,
    user: { id: uid, aud: "authenticated", role: "authenticated", email, app_metadata: { provider: provider || "google" }, user_metadata: { full_name: "Alex Member", given_name: "Alex" }, created_at: "2026-09-01T00:00:00Z" } };
}
const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const day = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return iso(d); };
function weights(days, start, end, todayToo) {
  const w = []; let id = 0;
  for (let k = days; k >= (todayToo ? 0 : 1); k--) { if (k % 9 === 4) continue; const t = start + (end - start) * (days - k) / days; const n = Math.sin(k * 1.7) * 0.9 + Math.cos(k * 0.6) * 0.6;
    w.push({ id: "w" + (++id), user_id: "U", logged_on: day(k), weight: +(t + n).toFixed(1), unit: "lb", note: k === 0 ? "Late dinner" : null, tags: [], updated_at: new Date().toISOString() }); }
  return w;
}
const R = {
  tdee: (k) => ({ id: "r-tdee-" + k, calculator: "tdee", calculated_at: day(k) + "T10:00:00Z", inputs: { units: "imperial", goal: "cut", weight: 206, bf: 18, steps: 9000 }, results: { r_tdee: "2,740", g_cal: "2,240", g_rate: "Moderate", g_sub: "Est. -1.0 lb/wk" } }),
  protein: (k) => ({ id: "r-pro-" + k, calculator: "protein", calculated_at: day(k) + "T10:00:00Z", inputs: { units: "imperial", weight: 208, bf: 18.5, goal: "cut" }, results: { r_opt: "165", r_min: "135", r_max: "186" } }),
  squat: (k) => ({ id: "r-1rm-" + k, calculator: "one_rep_max", calculated_at: day(k) + "T18:00:00Z", inputs: { units: "imperial", lift: "squat", weight: 264, reps: 5 }, results: { r_1rm: "297" } }),
  vo2: (k) => ({ id: "r-vo2-" + k, calculator: "vo2_max", calculated_at: day(k) + "T10:00:00Z", inputs: { units: "imperial", age: 34 }, results: { r_vo2: "44.1", r_rating: "Good" } }),
};
function profile(o) { return Object.assign({ user_id: "U", display_name: "Alex", character: { id: "tiny", options: {} }, weight_goal: 198, weight_goal_unit: "lb", goal_mode: "lose", goal_start: 216, milestone_step: null, preferred_unit: "lb", seen_stats: [], notes_notice_seen: true }, o || {}); }
const SEEDS = {
  empty: () => ({ profiles: [profile({ weight_goal: null, goal_mode: null, goal_start: null })], saved_results: [], weight_log: [] }),
  established: () => ({ profiles: [profile()], saved_results: [R.tdee(2), R.protein(2), R.squat(6), R.vo2(20)], weight_log: weights(40, 207.9, 205.0, true) }),
  notToday: () => ({ profiles: [profile()], saved_results: [R.tdee(2), R.protein(2), R.squat(6), R.vo2(20)], weight_log: weights(40, 207.9, 205.0, false) }),
  calorieOnly: () => ({ profiles: [profile({ weight_goal: null, goal_mode: null, goal_start: null })], saved_results: [R.tdee(0)], weight_log: [] }),
  proteinOnly: () => ({ profiles: [profile({ weight_goal: null, goal_mode: null, goal_start: null })], saved_results: [R.protein(2)], weight_log: [] }),
  liftOnly: () => ({ profiles: [profile({ weight_goal: null, goal_mode: null, goal_start: null })], saved_results: [R.squat(6)], weight_log: [] }),
  oneWeight: () => ({ profiles: [profile({ weight_goal: null, goal_mode: null, goal_start: null })], saved_results: [], weight_log: weights(0, 207.8, 207.8, true) }),
};
// The stand-in staging project, without a browser: its tables, accounts and request handler.
// Options (shared names with tests/fake-supabase.js): seed, ua and timezoneId (member() only: the browser's user agent and time zone), uid, email, provider, member (false: not invited),
// failNext (alias fail): { "table:METHOD": n | { count, status, body } | { skip, fail } }, delay (alias slow): ms
// before each table write or read, maxRows (rows per read, default 1000 like Supabase), constraints (per-table
// row rules, see tests/lib/postgrest-fake.js), tester, memberDown, noMemberRule, noHabits, consent (default true: the
// account has a health_consents row at the current policy version; false: no row, and while the caller has no row of
// any version, writes to health tables answer 400 consent_required like the database's consent trigger; saved_results
// inserts and habit_create also follow setConsent), savedCap (default 1000: like bm_20_saved_results_cap, a new saved
// result past it is P0001 saved_results_limit, the whole request refused; an existing (user_id, client_id) passes both checks).
// Habits check-ins answer like the habits migration (versions, conflicts, receipts, date checks). Controls returned:
// setRpcFail(fn, n, status), setLatency(fn, ms | { before, after } | args => either), setNow(ms) / now() for the stand-in's clock (habit_me
// today, the date checks and the XP "today"); member() adds clock(ms) and advance(ms), which move page.clock with it.
// Habits (H12): mode (off|testers|members|everyone, default testers) and testers (account ids; default the first
// signed-in account unless tester: false or member: false) drive habit_me.access and 'habits unavailable'; habit_status() answers only {mode};
// consent: false makes habit_create raise consent_required until a health_consents row exists; logMax,
// tzLockedUntil, pushEnabled, rewardsEnabled fill habit_me; habitMeHasData adds has_data to a no-access habit_me (P7's proposed change); rateLimits { create: [max, ms], writes: [max, ms] }
// ('too many requests'). Modelled RPCs are listed in RPCS below; any other RPC answers 404 PGRST202 and is pushed onto
// errors (which member() shares with page errors), so a suite that asserts errors is empty catches it. bytes counts
// response body bytes ({ total, byPath }). More controls: setMode, addTester/removeTester, setLogMax,
// setTzLockedUntil, setConsent, giveConsent(id), setRateLimit(bucket, max, ms), resetBytes.
// Time zones (H1): tz is the account's zone (default UTC; "today" is the harness clock's date there); noSettings starts
// the account with no habit_settings row (first run); habit_save_settings stores the zone and refuses one the database
// wouldn't take ('invalid time zone') or a change inside the lock ('time zone changed recently'). Like the migration, a
// saved change locks the zone for 12 hours (habit_me.tz_locked_until) and for 26 hours caps log_max at today in the zone
// it left (the earliest clock through a chain of changes); tzLockedUntil / setTzLockedUntil set a lock directly.
// setRpcFail(fn, n, status, body) answers with that body instead of { message: "upstream down" }. otpError: the body
// (with .status) /auth/v1/otp answers with, like Supabase's throttle. member(): timezoneId sets the browser's time zone,
// pushReady the env's pushReady, xpOn the live site's XP switch (layout.js XP_LIVE). weightXp: a weigh-in dated today
// earns the +10 weight reward in the XP stand-in.
function standIn(o = {}) {
  const uid = o.uid || "11111111-2222-3333-4444-555555555555";
  const db = Object.assign({ habits: [], habit_revisions: [], habit_entries: [], habit_week_pauses: [] }, typeof o.seed === "function" ? o.seed() : (SEEDS[o.seed || "established"])());
  if (!db.health_consents) db.health_consents = o.consent === false ? [] : [{ id: "hc1", user_id: "U", version: POLICY_VERSION, consented_at: "2026-12-01T00:00:00Z" }];
  Object.keys(db).forEach((t) => db[t].forEach((r) => { if (r.user_id === "U" || (r.user_id == null && ["profiles", "weight_log", "saved_results", "body_measurements", "health_consents"].includes(t))) r.user_id = uid; }));
  // errors: problems the stand-in found (an unknown RPC); member() also collects page errors here. bytes: response
  // body bytes served, in total and per path (the egress tests)
  const errors = o.errors || [], bytes = { total: 0, byPath: {} };
  const log = []; let fail = o.failNext || o.fail || {}; let slow = (typeof o.delay === "number" ? o.delay : o.slow) || 0, current = uid, memberDown = !!o.memberDown;
  const failed = failurePlan(() => fail, { status: 503, body: { message: "down" } });
  const session = sessionFor(uid, o.email || "member@example.com", o.provider, o.tokenTtl);
  // accounts on this device: the first one, plus any added with signInAs(); membership per account (invite-only beta)
  const sessions = { [uid]: session }, members = new Set(o.member === false ? [] : [uid]), deleted = new Set();
  const PRIVATE = ["profiles", "weight_log", "saved_results", "body_measurements"];   // members only; health_consents is owner-only (no members rule), see own below
  // the saved_results triggers, in their firing order (consent, then the cap), then any rules the test passed
  const savedCap = o.savedCap === undefined ? 1000 : o.savedCap;
  const constraints = (row, op, ctx) => {
    if (ctx.table === "saved_results" && op === "insert") {
      const has = (x) => ctx.rows.some((r) => r.user_id === x.user_id && r.client_id === x.client_id);
      if (!consent && !db.health_consents.some((c) => c.user_id === row.user_id)) return { status: 400, code: "P0001", message: "consent_required" };
      const earlier = ctx.batch.slice(0, ctx.index).filter((x) => x.user_id === row.user_id && !has(x)).length;
      if (ctx.rows.filter((r) => r.user_id === row.user_id).length + earlier >= savedCap) return { status: 400, code: "P0001", message: "saved_results_limit" };
    }
    const c = o.constraints, f = typeof c === "function" ? c : c && c[ctx.table];
    return f ? f(row, op, ctx) : null;
  };
  // unique keys of the real tables that the pages upsert into
  const UNIQUE = { weight_log: ["user_id", "logged_on"], profiles: ["user_id"], saved_results: ["user_id", "client_id"], health_consents: ["user_id"] };
  // the harness clock: real time unless setNow(ms) pinned it; from then on it runs on from that moment, like page.clock
  let nowAt = null, nowSetReal = 0;
  const now = () => (nowAt === null ? Date.now() : nowAt + (Date.now() - nowSetReal));
  const setNow = (ms) => { nowAt = ms; nowSetReal = Date.now(); };
  // per-RPC failure plan ({ fn: { n, status } }: the next n calls answer status with a raw server message) and
  // per-RPC latency (ms, or a function of the call's arguments): the call is applied at once, its answer comes back late
  const rpcFail = {}, latency = {};
  // the account's time zone, per account (no entry: no settings yet, the first run); "today" is the clock's date there
  const tzOf = {}; if (!o.noSettings) tzOf[uid] = o.tz || "UTC";
  const dateIn = (tz, ms) => new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  const tzOk = (tz) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch (e) { return false; } return /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2})$/.test(String(tz)); };
  // Check-ins, modelled on the habits migration (habit_set_done, habit_add_amount, habit_set_amount, habit_set_skip):
  // the same versions, conflicts, no-op answers, request-id receipts, date checks and error messages.
  const raise = (sqlstate, message) => { const e = new Error(message); e.sqlstate = sqlstate; throw e; };
  const addDays = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const entryOf = (id, d) => db.habit_entries.find((x) => x.habit_id === id && x.local_date === d);
  const entryJson = (id, d) => { const e = entryOf(id, d); return e ? { habit_id: e.habit_id, local_date: e.local_date, value: e.value, skipped: !!e.skipped, version: e.version } : { habit_id: id, local_date: d, value: 0, skipped: false, version: 0 }; };
  const owned = (who, id) => { const h = (db.habits || []).find((x) => x.id === id && x.user_id === who); if (!h) raise("P0002", "habit not found"); return h; };
  const revAt = (id, d) => (db.habit_revisions || []).filter((r) => r.habit_id === id && r.effective_from <= d).sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0] || { target: 1, days: 127 };
  // lm (log_max): the latest date that can be logged, today unless setLogMax() set a time-zone ceiling below it
  const checkDate = (h, d, today, lm) => {
    if (!d || d > today) raise("22023", "future dates can't be logged yet");
    if (lm && d > lm) raise("22023", "time zone changed recently: date not open yet");
    if (d < h.start_date) raise("22023", "before this habit started");
    if (h.archived_on && d >= h.archived_on) raise("22023", "habit is archived");
    if (d < addDays(today, -400)) raise("22023", "too far back");
  };
  const insert = (h, who, d, value, skipped) => { db.habit_entries.push({ habit_id: h.id, user_id: who, local_date: d, value, skipped, version: 1, updated_at: new Date(now()).toISOString() }); };
  const bump = (e) => { e.version++; e.updated_at = new Date(now()).toISOString(); };
  const receipts = {};
  const CHECKINS = {
    habit_set_done(a, who, today, lm) {
      const h = owned(who, a.p_habit);
      if (h.kind !== "binary") raise("22023", "use amounts for this habit");
      checkDate(h, a.p_date, today, lm);
      const want = a.p_done ? 1 : 0, e = entryOf(h.id, a.p_date);
      if (e) {
        if (e.value === want) return Object.assign(entryJson(h.id, a.p_date), { changed: false });
        if (a.p_expected_version != null && e.version !== a.p_expected_version) return Object.assign(entryJson(h.id, a.p_date), { conflict: true });
        e.value = want; if (a.p_done) e.skipped = false; bump(e);
      } else if (a.p_done) insert(h, who, a.p_date, 1, false);
      return Object.assign(entryJson(h.id, a.p_date), { changed: true });
    },
    habit_add_amount(a, who, today, lm) {
      if (!a.p_request) raise("22023", "request id required");
      const h = owned(who, a.p_habit), prior = receipts[who + "|" + a.p_request];
      if (prior) return Object.assign({}, prior, { replayed: true });
      if (h.kind !== "amount") raise("22023", "not an amount habit");
      if (!a.p_delta || Math.abs(a.p_delta) > 100000) raise("22023", "invalid amount");
      checkDate(h, a.p_date, today, lm);
      const e = entryOf(h.id, a.p_date);
      if (e) { e.value = Math.min(1000000, Math.max(0, e.value + a.p_delta)); bump(e); } else insert(h, who, a.p_date, Math.max(0, a.p_delta), false);
      return (receipts[who + "|" + a.p_request] = entryJson(h.id, a.p_date));
    },
    habit_set_amount(a, who, today, lm) {
      const h = owned(who, a.p_habit);
      if (h.kind !== "amount") raise("22023", "not an amount habit");
      if (a.p_value == null || a.p_value < 0 || a.p_value > 1000000) raise("22023", "invalid amount");
      checkDate(h, a.p_date, today, lm);
      const e = entryOf(h.id, a.p_date);
      if (e) {
        if (e.value === a.p_value) return Object.assign(entryJson(h.id, a.p_date), { changed: false });
        if (a.p_expected_version != null && e.version !== a.p_expected_version) return Object.assign(entryJson(h.id, a.p_date), { conflict: true });
        e.value = a.p_value; bump(e);
      } else insert(h, who, a.p_date, a.p_value, false);
      return Object.assign(entryJson(h.id, a.p_date), { changed: true });
    },
    habit_set_skip(a, who, today, lm) {
      const h = owned(who, a.p_habit);
      if (h.cadence !== "daily") raise("22023", "weekly goals use Pause this week");
      checkDate(h, a.p_date, today, lm);
      const e = entryOf(h.id, a.p_date), skip = !!a.p_skip;
      if (skip && e && e.value >= revAt(h.id, a.p_date).target) raise("22023", "already complete; undo it first");
      if (!e) insert(h, who, a.p_date, 0, skip);
      else if (!!e.skipped !== skip) { e.skipped = skip; bump(e); }
      return entryJson(h.id, a.p_date);
    },
  };
  // ---- Access (H7): habit_config.mode decides who may use Habits; habit_status() tells anyone only {mode} ----
  // mode: off | testers | members | everyone (default testers, the staging setting); testers: the habit_testers list
  // (default: the signed-in account, unless tester: false). 'members' admits invited members and testers (the staging
  // overlay's is_member_id). A signed-in caller outside the mode gets 'habits unavailable' from every habit RPC and no
  // habit rows; habit_me is for signed-in callers only, and habit_me.tester always equals access, like the migration.
  let mode = o.mode || "testers";
  const MODES = ["off", "testers", "members", "everyone"];
  if (!MODES.includes(mode)) throw new Error("members-harness: mode must be one of " + MODES.join("|"));
  const testers = new Set(o.testers || (o.tester === false || (o.tester === undefined && o.member === false) ? [] : [uid]));   // an uninvited account isn't a tester unless a suite says so
  const access = (who) => !!who && (mode === "everyone" ? true : mode === "members" ? members.has(who) || testers.has(who) : mode === "testers" ? testers.has(who) : false);
  // habit_me extras: log_max (a time-zone ceiling below today, setLogMax), tz_locked_until, push_enabled, rewards_enabled
  let logMax = o.logMax || null, tzLockedUntil = o.tzLockedUntil || null;
  // a saved time zone change, per account (habit_settings.tz_changed_at and prev_time_zone): for 12 hours the zone can't
  // change again (tz_locked_until), and for 26 hours log_max stops at today in prev (habit_log_max_for)
  const tzChange = {};
  const H12 = 12 * 36e5, H26 = 26 * 36e5;
  const wall = (tz, ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  const lockFor = (who) => { const c = tzChange[who]; return tzLockedUntil || (c && c.at > now() - H12 ? new Date(c.at + H12).toISOString() : null); };
  const logMaxFor = (who, today) => {
    let t = today; const c = tzChange[who];
    if (c && c.at > now() - H26) { const p = dateIn(c.prev, now()); if (p < t) t = p; }
    return logMax && logMax < t ? logMax : t;
  };
  const meFor = (who, cx) => {
    const acc = access(who);
    // habitMeHasData (P7, proposed for the Habits migrations): without access, habit_me also says whether habit rows remain
    if (!acc) return o.habitMeHasData ? { signed_in: true, tester: false, access: false, mode, has_data: ["habits", "habit_settings", "habit_xp_accounts", "habit_xp_awards", "habit_xp_rewards", "habit_devices"].some((t) => (db[t] || []).some((r) => r.user_id === who)) } : { signed_in: true, tester: false, access: false, mode };
    const tz = tzOf[who];
    return { signed_in: true, tester: true, access: true, mode, push_enabled: !!o.pushEnabled, rewards_enabled: o.rewardsEnabled !== false,
      settings: tz ? { time_zone: tz, reminders_paused: false, show_names: false } : null, today: tz ? cx.today : null, log_max: tz ? cx.logMax : null, tz_locked_until: lockFor(who) };
  };
  // PostgREST's status for a raised SQLSTATE (its documented mapping)
  const pgStatus = (c, authed) => (c === "42501" ? (authed ? 403 : 401) : c === "P0001" ? 400 : c === "23503" || c === "23505" ? 409 : c === "25006" ? 405
    : /^(08|53)/.test(c) && c !== "53400" ? 503 : /^(28|0L|0P)/.test(c) ? 403 : c === "42883" || c === "42P01" ? 404
    : /^(09|25|2D|38|39|3B|40|53|54|55|57|58|F0|HV|P0|XX)/.test(c) || c === "42P17" ? 500 : 400);
  // DB throttles (H7 ops): 50 creates a day, 200 check-in writes a minute per account, on the harness clock
  const limits = Object.assign({ create: [50, 864e5], writes: [200, 6e4] }, o.rateLimits || {}), hits = {};
  const rate = (who, b) => {
    const lim = limits[b]; if (!lim) return;
    const k = who + "|" + b, t = now(), list = (hits[k] = (hits[k] || []).filter((x) => x > t - lim[1]));
    if (list.length >= lim[0]) raise("54000", "too many requests");
    list.push(t);
  };
  // Health consent (X6): with consent: false, creating a habit raises consent_required until a health_consents row
  // exists for the account (the page writes it through /rest/v1/health_consents, or giveConsent(id))
  let consent = o.consent !== false;
  const needConsent = (who) => { if (!consent && !db.health_consents.some((r) => r.user_id === who)) raise("P0001", "consent_required"); };
  // a small stand-in for the XP ledger (the real rules are tested in tests/habits/db.test.js): 35 XP for each habit
  // done today, up to 3 a day; undo takes it back. 1,390 XP from earlier days.
  const xpGoal = {};
  const xpState = (today, who) => {
    const doneToday = new Set(db.habit_entries.filter((e) => e.local_date === today && !e.skipped && e.value >= (((db.habit_revisions || []).find((r) => r.habit_id === e.habit_id) || {}).target || 1)).map((e) => e.habit_id));
    const n = Math.min(doneToday.size, 3);
    // the weight reward (006), with weightXp: +10 once a day for a weigh-in dated today
    const w = !!o.weightXp && !!who && (db.weight_log || []).some((r) => r.user_id === who && r.logged_on === today);
    return { total: 1390 + 35 * n + (w ? 10 : 0), today: { date: today, xp: 35 * n, rewards: n, max: 105 }, rules: { habit_xp: 35, daily_rewards: 3, weekly_xp: 45, weight_xp: 10, measure_xp: 20, profile_xp: 20, result_xp: 20 },
      rewards: { weight: { earned: w, xp: w ? 10 : 0, date: today }, measure: { earned: false, xp: 0 }, profile: { earned: false, xp: 0 }, first_result: { earned: false, xp: 0 } } };
  };

  const stamp = () => new Date(now()).toISOString();
  // lifetime stats before a Monday (H3): the page's player() rules over the stored days < p_before and weeks starting
  // before it, from logic.js so they can't drift
  const lifetimeStats = (who, before, today) => {
    const hs = db.habits.filter((h) => h.user_id === who), revs = db.habit_revisions, ix = HL.index(db.habit_entries.filter((e) => e.user_id === who));
    const pauses = (db.habit_week_pauses || []).filter((x) => x.user_id === who || hs.some((h) => h.id === x.habit_id));
    let checks = 0, met = false; const days = {}, weeks = {};
    const mark = (ws, g) => { (weeks[ws] = weeks[ws] || {})[g] = 1; };
    hs.forEach((h) => {
      const t = HL.templateOf(h.template), g = t && t.group ? t.group : "Other";
      if (h.cadence === "weekly") {
        for (let ws = HL.weekStart(h.start_date); ws < before && ws <= today; ws = HL.addDays(ws, 7)) {
          const w = HL.weekStatus(h, revs, ix, pauses, ws, today);
          if (w.state === "inactive" || w.state === "future") continue;
          checks += w.sessions; if (w.sessions) mark(ws, g); if (w.state === "met") met = true;
        }
        return;
      }
      for (let d = h.start_date; d < before && d <= today; d = HL.addDays(d, 1)) {
        const st = HL.dayStatus(h, revs, ix, d, today).status;
        if (st === "done") { checks++; mark(HL.weekStart(d), g); }
        if (["done", "missed", "partial", "pending"].includes(st)) { const x = days[d] = days[d] || { n: 0, done: 0 }; x.n++; if (st === "done") x.done++; }
      }
    });
    return { before, checks, perfect_days: Object.keys(days).filter((d) => days[d].n >= 2 && days[d].done === days[d].n).length, week_met: met,
      rounded_week: Object.keys(weeks).some((ws) => weeks[ws].Move && weeks[ws].Fuel && weeks[ws].Focus) };
  };
  const activeCount = (who) => db.habits.filter((x) => x.user_id === who && !x.archived_at).length;
  // Every RPC the stand-in answers. anon: callable signed out; open: not behind the Habits mode; bucket: throttled.
  // Anything else is an unknown function (404 PGRST202, recorded in errors).
  const ck = (f) => ({ bucket: "writes", run: (a, who, cx) => Object.assign(f(a, who, cx.today, cx.logMax), { xp: xpState(cx.today, who) }) });
  const RPCS = {
    habit_status: { anon: true, open: true, run: () => ({ mode }) },
    habit_me: { open: true, run: (a, who, cx) => meFor(who, cx) },          // granted to authenticated only
    habit_save_settings: { run(a, who, cx) {
      const tz = a.p_time_zone;
      if (!tzOk(tz)) raise("22023", "invalid time zone");
      const cur = tzOf[who];
      if (cur && cur !== tz) {                                             // a change (the first save sets it freely)
        const lock = lockFor(who);
        if (lock && Date.parse(lock) > now()) raise("22023", "time zone changed recently");
        // the zone whose date caps logging: while a cap is on, whichever of it and the zone being left has the earlier
        // wall clock now (a tie keeps the cap); otherwise the zone being left
        const c = tzChange[who], t0 = now();
        const ceiling = c && c.at > t0 - H26 ? (wall(cur, t0) < wall(c.prev, t0) ? cur : c.prev) : cur;
        tzChange[who] = { at: t0, prev: ceiling };
      }
      tzOf[who] = tz;
      const t = dateIn(tz, now());
      return meFor(who, { today: t, logMax: logMaxFor(who, t) });
    } },
    habit_device_status: { run: () => ({ state: "none" }) },
    habit_xp_state: { run: (a, who, cx) => xpState(cx.today, who) },
    habit_set_done: ck(CHECKINS.habit_set_done), habit_add_amount: ck(CHECKINS.habit_add_amount),
    habit_set_amount: ck(CHECKINS.habit_set_amount), habit_set_skip: ck(CHECKINS.habit_set_skip),
    habit_create: { bucket: "create", run(a, who, cx) {
      const p = a.p || {}, rid = p.request_id || null;
      if (rid && receipts[who + "|create|" + rid]) return receipts[who + "|create|" + rid];
      const mine = db.habits.filter((x) => x.user_id === who);
      if (activeCount(who) >= 30) raise("54000", "too many habits");
      if (mine.length >= 100) raise("54000", "too many habits in total");
      const cadence = p.cadence, days = cadence === "weekly" ? 127 : p.days == null ? 127 : +p.days;
      let target = p.target == null ? 1 : +p.target;
      if (cadence === "weekly" && !(target >= 1 && target <= 7)) raise("22023", "weekly target must be 1-7");
      if (p.kind === "binary" && cadence === "daily") target = 1;
      needConsent(who);                                                   // the BEFORE INSERT consent trigger
      const h = { id: randomUUID(), user_id: who, name: String(p.name || "").trim(), template: p.template || null, icon: p.icon || "check", color: p.color || "lavender",
        kind: p.kind, unit: p.kind === "amount" ? String(p.unit || "").trim() : null, quick_add: p.kind === "amount" && p.quick_add != null ? +p.quick_add : null,
        cadence, start_date: cx.today, archived_at: null, archived_on: null, reminder_enabled: !!p.reminder_enabled,
        reminder_time: p.reminder_time ? (String(p.reminder_time).length === 5 ? p.reminder_time + ":00" : p.reminder_time) : null,
        reminder_days: cadence === "weekly" ? (p.reminder_days == null ? 127 : +p.reminder_days) : null, reminder_paused: false,
        sort_order: mine.length ? Math.max(...mine.map((x) => x.sort_order || 0)) + 1 : 0, version: 1, created_at: stamp(), updated_at: stamp() };
      db.habits.push(h);
      db.habit_revisions.push({ habit_id: h.id, user_id: who, effective_from: cadence === "weekly" ? HL.weekStart(cx.today) : cx.today, target, days });
      const res = { id: h.id, start_date: h.start_date };
      if (rid) receipts[who + "|create|" + rid] = res;
      return res;
    } },
    habit_update: { run(a, who, cx) {
      const h = owned(who, a.p_habit), p = a.p || {};
      if (a.p_expected_version != null && h.version !== a.p_expected_version) raise("40001", "habit changed elsewhere; reload");
      if (h.archived_at) raise("22023", "habit is archived");
      let rev = null;
      if ("target" in p || "days" in p) {
        const eff = h.cadence === "weekly" ? HL.addDays(HL.weekStart(cx.today), 7) : HL.addDays(cx.today, 1), cur = revAt(h.id, eff);
        let nt = p.target != null ? +p.target : cur.target; const nd = h.cadence === "weekly" ? 127 : p.days != null ? +p.days : cur.days;
        if (h.kind === "binary" && h.cadence === "daily") nt = 1;
        if (h.cadence === "weekly" && !(nt >= 1 && nt <= 7)) raise("22023", "weekly target must be 1-7");
        if (nt !== cur.target || nd !== cur.days) rev = { eff, nt, nd };
      }
      if (p.name != null) h.name = String(p.name).trim();
      if (p.icon) h.icon = p.icon; if (p.color) h.color = p.color;
      if (h.kind === "amount") { if (p.unit != null) h.unit = String(p.unit).trim(); if (p.quick_add != null) h.quick_add = +p.quick_add; }
      if (p.reminder_enabled != null) h.reminder_enabled = !!p.reminder_enabled;
      if ("reminder_time" in p) h.reminder_time = p.reminder_time ? (String(p.reminder_time).length === 5 ? p.reminder_time + ":00" : p.reminder_time) : null;
      if (h.cadence === "weekly" && p.reminder_days != null) h.reminder_days = +p.reminder_days;
      if (p.reminder_paused != null) h.reminder_paused = !!p.reminder_paused;
      h.version++; h.updated_at = stamp();
      if (rev) {
        db.habit_revisions = db.habit_revisions.filter((r) => !(r.habit_id === h.id && r.effective_from > rev.eff));
        const ex = db.habit_revisions.find((r) => r.habit_id === h.id && r.effective_from === rev.eff);
        if (ex) { ex.target = rev.nt; ex.days = rev.nd; } else db.habit_revisions.push({ habit_id: h.id, user_id: who, effective_from: rev.eff, target: rev.nt, days: rev.nd });
      }
      return { id: h.id, version: h.version };
    } },
    habit_archive: { run(a, who, cx) {
      const h = owned(who, a.p_habit);
      if (!h.archived_at) { h.archived_at = stamp(); h.archived_on = HL.addDays(cx.today, 1); }
      h.reminder_enabled = false; h.version++; h.updated_at = stamp();
      return { id: h.id, archived_on: h.archived_on };
    } },
    habit_unarchive: { run(a, who, cx) {
      const h = owned(who, a.p_habit);
      if (!h.archived_at && !h.archived_on) return { id: h.id, archived_on: null, version: h.version, xp: xpState(cx.today, who) };   // a repeated Undo
      if (h.archived_on !== HL.addDays(cx.today, 1)) raise("22023", "can only undo today");
      if (activeCount(who) >= 30) raise("54000", "too many habits");
      h.archived_at = null; h.archived_on = null; h.reminder_enabled = false; h.version++; h.updated_at = stamp();
      return { id: h.id, archived_on: null, version: h.version, xp: xpState(cx.today, who) };
    } },
    habit_delete: { run(a, who, cx) {
      const h = owned(who, a.p_habit), gone = (r) => r.habit_id !== h.id;
      db.habit_entries = db.habit_entries.filter(gone); db.habit_revisions = db.habit_revisions.filter(gone);
      if (db.habit_week_pauses) db.habit_week_pauses = db.habit_week_pauses.filter(gone);
      db.habits = db.habits.filter((x) => x.id !== h.id);
      if (xpGoal[who] === h.id) xpGoal[who] = null;
      return { id: h.id, deleted: true, xp: xpState(cx.today, who) };
    } },
    habit_set_week_pause: { run(a, who, cx) {
      const h = owned(who, a.p_habit), ws = a.p_week_start;
      if (h.cadence !== "weekly") raise("22023", "only weekly goals can pause a week");
      if (!HL.isDate(ws) || HL.isoDow(ws) !== 1) raise("22023", "weeks start on Monday");
      if (ws > HL.weekStart(cx.today)) raise("22023", "future weeks can't be paused yet");
      if (ws < HL.weekStart(h.start_date)) raise("22023", "before this habit started");
      db.habit_week_pauses = (db.habit_week_pauses || []).filter((x) => !(x.habit_id === h.id && x.week_start === ws));
      if (a.p_paused) db.habit_week_pauses.push({ habit_id: h.id, user_id: who, week_start: ws });
      return { habit_id: h.id, week_start: ws, paused: !!a.p_paused };
    } },
    habit_set_xp_goal: { run(a, who, cx) {
      const h = owned(who, a.p_habit);
      if (h.cadence !== "weekly") raise("22023", "only a weekly goal can earn the weekly bonus");
      if (h.archived_at) raise("22023", "habit is archived");
      xpGoal[who] = h.id;
      return xpState(cx.today, who);
    } },
    habit_lifetime_stats: { run(a, who, cx) {
      if (!HL.isDate(a.p_before) || HL.isoDow(a.p_before) !== 1) raise("22023", "p_before must be a Monday");
      return lifetimeStats(who, a.p_before, cx.today);
    } },
    // F5 (Photos): the photos page asks for the caller's usage once its list loads. This stand-in keeps no photos, so it
    // answers none used, with the limits tests/fake-supabase.js uses (P6's Settings row opens /progress-photos/).
    photo_usage: { open: true, run: () => ({ sessions: 0, files: 0, bytes: 0, limits: { sessions: 1100, files: 10000, bytes: 5368709120 } }) },
  };
  const caller = (h) => { const tok = String(h["authorization"] || "").replace(/^Bearer /, "").split("."); try { return JSON.parse(Buffer.from(tok[1], "base64url").toString()).sub || null; } catch (e) { return null; } };
  // req: { method, url, headers, body (string or null) } -> what route.fulfill takes
  async function handle(req) {
    const out = await answer(req), n = Buffer.byteLength(out.body == null ? "" : String(out.body)), path = new URL(req.url).pathname;
    bytes.total += n; bytes.byPath[path] = (bytes.byPath[path] || 0) + n;
    return out;
  }
  async function answer(req) {
    const u = new URL(req.url), m = String(req.method || "GET").toUpperCase(), json = (s, d) => ({ status: s, contentType: "application/json", body: JSON.stringify(d) });
    const h = {}; Object.keys(req.headers || {}).forEach((k) => { h[k.toLowerCase()] = req.headers[k]; });
    const text = req.body == null ? null : String(req.body);
    log.push({ m, path: u.pathname, q: u.search, body: text, apikey: h.apikey || null, auth: h.authorization || null });
    const who = caller(h), meS = sessions[who] || session;
    if (u.pathname.startsWith("/auth/v1/user")) return deleted.has(who) ? json(403, { code: "user_not_found", message: "User from sub claim in JWT does not exist" }) : json(200, meS.user);
    if (u.pathname.startsWith("/auth/v1/token")) return json(200, sessions[current] || session);
    if (u.pathname === "/rest/v1/rpc/member_me" && memberDown) return json(503, { message: "upstream unavailable" });
    if (u.pathname === "/rest/v1/rpc/member_me") return o.noMemberRule ? json(404, { code: "PGRST202", message: "Could not find the function public.member_me without parameters" }) : json(200, { member: members.has(who), tester: testers.has(who) });
    if (u.pathname === "/auth/v1/otp" && o.otpError) return json(o.otpError.status || 429, o.otpError);
    if (u.pathname.startsWith("/auth/v1/")) return json(200, {});
    // "today" is the harness clock's date (setNow / advance, like the page's clock) in the account's time zone
    const tzToday = dateIn(tzOf[who] || "UTC", now());
    const fn = u.pathname.startsWith("/rest/v1/rpc/") ? u.pathname.slice(13) : null;
    if (fn === "delete_my_account") { const rf = rpcFail[fn]; if (rf && rf.n > 0) { rf.n--; return json(rf.status, { message: "upstream down" }); } }
    // delete_my_account, in small: every row of the caller in every table, the invitation and the account
    if (u.pathname === "/rest/v1/rpc/delete_my_account") {
      if (!who || !sessions[who]) return json(401, { code: "PGRST301", message: "JWT invalid" });
      Object.keys(db).forEach((t) => { if (Array.isArray(db[t])) db[t] = db[t].filter((r) => r.user_id !== who); });
      members.delete(who); deleted.add(who); return { status: 204, body: "" };
    }
    if (u.pathname.startsWith("/auth/v1/admin/users/") && m === "DELETE") return deleted.has(decodeURIComponent(u.pathname.split("/").pop())) ? json(404, { message: "User not found" }) : json(200, {});
    if (fn) {
      const rf = rpcFail[fn]; if (rf && rf.n > 0) { rf.n--; return json(rf.status, rf.body || { message: "upstream down" }); }
      if (fn === "habit_me" && o.noHabits) return json(404, { message: "Could not find the function public.habit_me" });
      let args = {}; try { args = JSON.parse(text || "{}") || {}; } catch (e) {}
      const r = RPCS[fn];
      if (!r) {
        // an RPC this stand-in doesn't model: PostgREST's 404, and a line in errors (suites assert errors is empty)
        const sig = Object.keys(args).join(", ");
        errors.push("stand-in: unknown RPC " + fn + "(" + sig + ")");
        return json(404, { code: "PGRST202", details: "Searched for the function public." + fn + (sig ? " with parameters " + sig : " without parameters") + ", but no matches were found in the schema cache.", hint: null,
          message: "Could not find the function public." + fn + (sig ? "(" + sig + ")" : " without parameters") + " in the schema cache" });
      }
      // latency: a number is the answer's trip back (the write is applied at once); { before, after } also delays the
      // request on its way in (the write is applied late)
      const lv = typeof latency[fn] === "function" ? latency[fn](args) : latency[fn] || 0;
      const lag = typeof lv === "number" ? { before: 0, after: lv } : { before: lv.before || 0, after: lv.after || 0 };
      if (slow && CHECKINS[fn]) await wait(slow);
      if (lag.before) await wait(lag.before);
      let out;
      try {
        if (!r.anon && !who) raise("42501", "permission denied for function " + fn);
        if (!r.open && !access(who)) raise("42501", "habits unavailable");
        if (r.bucket) rate(who, r.bucket);
        out = json(200, r.run(args, who, { today: tzToday, logMax: logMaxFor(who, tzToday) }));
      } catch (e) { if (!e.sqlstate) throw e; out = json(pgStatus(e.sqlstate, !!who), { code: e.sqlstate, message: e.message, details: null, hint: null }); }
      if (lag.after) await wait(lag.after);
      return out;
    }
    const t = u.pathname.replace("/rest/v1/", "");
    if (slow) await new Promise((res) => setTimeout(res, slow));
    const f = failed.take(t + ":" + m); if (f) return json(f.status, f.body);
    // the database's rules, in small: private tables show and take only the caller's own rows, and only for members
    const own = PRIVATE.includes(t) || t === "health_consents";   // health_consents: owner-only, like its RLS
    // Habits tables answer only inside the Habits mode (RLS: own rows and habit_access_ok())
    if (/^habit/.test(t) && !who) return json(401, { code: "42501", message: "permission denied for table " + t });   // no anon grants
    if (/^habit/.test(t) && !access(who)) return m === "GET" || m === "HEAD" ? json(200, []) : json(403, { code: "42501", message: 'new row violates row-level security policy for table "' + t + '"' });
    if (PRIVATE.includes(t) && !members.has(who)) return m === "GET" || m === "HEAD" ? json(200, []) : json(403, { code: "42501", message: 'new row violates row-level security policy "members only"' });
    let body = text;
    if (m === "POST" || m === "PATCH") {
      let data = []; try { data = JSON.parse(text || "[]"); } catch (e) {}
      let list = Array.isArray(data) ? data : [data];
      if (own) {
        list = list.filter((x) => !(x.user_id && x.user_id !== who));     // another account's rows are dropped
        list.forEach((x) => { if (!x.user_id) x.user_id = who; });
        if (u.searchParams.has("columns") && !/(^|,)"?user_id"?(,|$)/.test(u.searchParams.get("columns"))) u.searchParams.set("columns", u.searchParams.get("columns") + ',"user_id"');
      }
      if (m === "PATCH" && !list.length) return json(200, []);
      // the consent trigger, in small (consent: false): without a health_consents row of any version, no new or edited health rows
      if (o.consent === false && !(db.health_consents || []).some((x) => x.user_id === who) && needsConsent(t, m, list, db[t], who))
        return json(400, { code: "P0001", message: "consent_required", details: null, hint: null });
      body = JSON.stringify(m === "PATCH" ? list[0] : list);
    }
    // filters, order, paging and upserts: the shared PostgREST fake
    const out = PG.handle({ method: m, url: u, headers: h, body }, db[t] || [], {
      table: t, maxRows: o.maxRows === undefined ? 1000 : o.maxRows, unique: UNIQUE[t] ? [UNIQUE[t]] : [], constraints,
      visible: (row) => !own || row.user_id === who,
      insertDefaults: () => ({ id: t[0] + Math.random().toString(36).slice(2, 8), updated_at: new Date().toISOString(), calculated_at: new Date().toISOString() }),
    });
    if (db[t] || (m !== "GET" && m !== "HEAD")) db[t] = out.rows;
    return { status: out.status, headers: Object.assign({ "access-control-expose-headers": "Content-Range" }, out.headers), body: out.body };
  }
  return { uid, db, log, errors, bytes, session, sessions, members, deleted, handle,
    get mode() { return mode; }, setMode: (mm) => { if (!MODES.includes(mm)) throw new Error("mode must be one of " + MODES.join("|")); mode = mm; },
    testers, addTester: (id) => testers.add(id), removeTester: (id) => testers.delete(id),
    setLogMax: (d) => { logMax = d || null; }, setTzLockedUntil: (t) => { tzLockedUntil = t || null; },
    setConsent: (on) => { consent = !!on; }, giveConsent: (id) => { if (!db.health_consents.some((r) => r.user_id === (id || uid))) db.health_consents.push({ user_id: id || uid, consented_at: stamp() }); },
    setRateLimit: (bucket, max, windowMs) => { limits[bucket] = [max, windowMs]; },
    resetBytes: () => { bytes.total = 0; bytes.byPath = {}; },
    get current() { return current; }, setCurrent: (id) => { current = id; },
    setFail: (f) => { fail = f; }, setSlow: (ms) => { slow = ms; },
    now, setNow, advanceNow: (ms) => setNow(now() + ms),
    setRpcFail: (fname, n, status, body) => { rpcFail[fname] = { n: n == null ? 1 : n, status: status || 503, body: body || null }; },
    tzOf, setTz: (id, tz) => { tzOf[id || uid] = tz; },
    setLatency: (fname, ms) => { latency[fname] = ms; },
    setMemberDown: (on) => { memberDown = on; }, setMember: (id, on) => { if (on) members.add(id); else members.delete(id); }, invite: (id) => members.add(id) };
}
async function member(browser, o = {}) {
  const phone = o.width ? o.width <= 500 : o.phone !== false;
  // ua: a userAgent for the context (an iPhone, an in-app browser); locale: the context's locale (e.g. 'de-DE')
  const ctx = await browser.newContext(Object.assign(phone ? { viewport: { width: o.width || 390, height: o.height || 844 }, deviceScaleFactor: o.dpr || 2, isMobile: true, hasTouch: true, reducedMotion: o.reduced ? "reduce" : "no-preference" }
    : { viewport: { width: o.width || 1440, height: 900 }, deviceScaleFactor: o.dpr || 1, reducedMotion: o.reduced ? "reduce" : "no-preference" }, (o.ua || o.userAgent) ? { userAgent: o.ua || o.userAgent } : {}, o.locale ? { locale: o.locale } : {}, o.timezoneId ? { timezoneId: o.timezoneId } : {}));
  const sb = standIn(o), { uid, db, log, session, sessions } = sb;
  const live = !!o.live, KEY = live ? PROD_KEY : STAGING_KEY, base = live ? LIVE_BASE : BASE;
  const envBody = o.env !== undefined ? o.env : live ? { enabled: true, live: true, vapidPublicKey: null, pushReady: !!o.pushReady }
    : { enabled: true, supabaseUrl: SB, supabaseKey: "sb_publishable_review", vapidPublicKey: o.pushReady ? "BAx" : null, pushReady: !!o.pushReady, membersRule: !!o.membersRule };
  await ctx.route("**/api/habits/env", (r) => envBody === null ? r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"Not found."}' })
    : r.fulfill({ contentType: "application/javascript", body: `window.BM_HABITS_ENV=${JSON.stringify(envBody)};` }));
  if (live) {
    await ctx.route("https://accounts.google.com/**", (r) => r.abort());
    await ctx.route(LIVE_BASE + "/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/habits/env") return route.fallback();
      const res = await route.fetch({ url: BASE + u.pathname + u.search });
      let body = await res.body();
      if (u.pathname === "/assets/js/layout.js" && o.accountsLive !== false) body = Buffer.from(body.toString("utf8").replace("var ACCOUNTS_LIVE = false;", "var ACCOUNTS_LIVE = true;"));
      if (u.pathname === "/assets/js/layout.js" && o.xpOn) body = Buffer.from(body.toString("utf8").replace("var XP_LIVE = false;", "var XP_LIVE = true;"));   // the launch deploy's XP switch
      return route.fulfill({ response: res, body });
    });
    await ctx.route(PROD_SB + "/**", async (route) => {
      const r = route.request();
      return route.fulfill(await sb.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() }));
    });
  }
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.__ph=[];window.posthog={init(k,c){__ph.push(['init',k,c])},register(a){__ph.push(['register',a])},capture(n,p){__ph.push(['capture',n,p])},identify(i,p){__ph.push(['identify',i,p])},reset(){},get_distinct_id(){return 'anon'}};" }));
  await ctx.route(SB + "/**", async (route) => {
    const r = route.request();
    return route.fulfill(await sb.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() }));
  });
  // the account endpoints: the real api/ modules against this stand-in (tests/lib/account-api.js); no Photos on the server
  // unless o.photosLive. api.plan: scripted answers used first; api.log: what the page sent and got
  const api = await require("./lib/account-api.js").route(ctx, { plan: [], log: [], project: sb.handle,
    env: { SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_review", SUPABASE_SECRET_KEY: "sb_secret_test_review", PHOTOS_LIVE: o.photosLive ? "1" : "" } });
  if (o.local) await ctx.addInitScript((l) => { if (!sessionStorage.getItem("__lw")) { localStorage.setItem("bm.weighins", JSON.stringify(l)); sessionStorage.setItem("__lw", "1"); } }, o.local);
  await ctx.addInitScript(({ s, key, signedIn }) => { window.__BM_ANALYTICS_TEST = true; if (signedIn && !sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); } }, { s: session, key: KEY, signedIn: o.signedIn !== false });
  const page = await ctx.newPage(); const errors = sb.errors; page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  // a second account on the same device: its session replaces the first in this browser (as after a real switch)
  const signInAs = async (id, email, seedFn) => {
    sessions[id] = sessionFor(id, email || id.slice(0, 4) + "@example.com", null, o.tokenTtl); sb.setCurrent(id);
    if (seedFn) { const extra = seedFn(); Object.keys(extra).forEach((tb) => { db[tb] = (db[tb] || []).concat(extra[tb].map((x) => Object.assign({}, x, { user_id: x.user_id === "U" ? id : x.user_id }))); }); }
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(sessions[id])]);
  };
  const signOut = async () => { await page.evaluate((k) => localStorage.removeItem(k), KEY); };
  // one clock for the page and the stand-in: clock(ms) pins both (call it before page.goto), advance(ms) moves both on
  const clock = async (ms) => { sb.setNow(ms); await page.clock.install({ time: ms }); };
  const advance = async (ms) => { sb.advanceNow(ms); await page.clock.runFor(ms); };
  return { ctx, page, db, log, errors, BASE: base, SB, session, api, sb, bytes: sb.bytes, setFail: sb.setFail, setSlow: sb.setSlow, signInAs, signOut,
    setNow: sb.setNow, now: sb.now, setRpcFail: sb.setRpcFail, setLatency: sb.setLatency, clock, advance,
    setMode: sb.setMode, addTester: sb.addTester, setLogMax: sb.setLogMax, setTz: sb.setTz, setTzLockedUntil: sb.setTzLockedUntil, setConsent: sb.setConsent, giveConsent: sb.giveConsent,
    setMemberDown: sb.setMemberDown, setMember: sb.setMember, invite: sb.invite };
}
module.exports = { member, standIn, sessionFor, SEEDS, R, day, weights, BASE, POLICY_VERSION };
