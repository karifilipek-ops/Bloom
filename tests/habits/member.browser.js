// Habits in the members layout (what an allowlisted tester really sees), on the members stand-in
// (tests/members-harness.js): its check-ins answer like the habits migration (versions, conflicts, receipts, date
// checks), with per-RPC latency and failures and a clock shared with page.clock. Synthetic data only.
//   python3 -m http.server 8765   (in the repo), then   BASE=http://localhost:8765 node tests/habits/member.browser.js
// Prints "N passed, M failed"; exits 1 when anything failed.
//
// H1 setting up and editing (error copy, first-run time zone, consent retry, per-account drafts), H4 (time zone
// ceiling, rewards, XP copy, level-up once) and H5 Track A (no reminder UI, route or service worker while push is off).
// H2 Ticking off and Undo: the write queue (check, Undo and keyboard repeats end on the last intent), real conflicts
// only, rapid quick adds, refresh during a write, XP order across habits, failed saves, midnight, the Undo bar.
// H12 coverage (20): amount (quick add, Edit amount), skip and unskip, a weekly session and pause, Edit target/days, archive.
// H3 History: the 400-day window with the database's counts before it, navigation, the reload throttle, memoization
// and the cold-open egress budget (H11). H2 re-grade: focus after Undo, intents sent on leaving, a failed quick add
// keeping its taps, conflict and XP copy, the new-day line, the server's day around midnight.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { member, standIn, SEEDS } = require("../members-harness");
const { hitbox } = require("../lib/hitbox");
const BASE_URL = () => process.env.BASE || "http://localhost:8765";
const L = require(path.join(__dirname, "..", "..", "assets/js/habits/logic.js"));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// four daily habits, nothing logged on `today` (the account's time zone in the stand-in is UTC)
function seedFor(today, extra, weekly) {
  return () => {
    const s = SEEDS.notToday(), st = L.addDays(today, -30);
    const H = (id, name, tpl, icon, kind, unit, qa, so) => ({ id, user_id: "U", name, template: tpl, icon, color: "lavender", kind, unit, quick_add: qa, cadence: "daily", start_date: st,
      archived_at: null, archived_on: null, reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: so, version: 1 });
    s.habits = [H("h1", "Take creatine", "creatine", "jar", "binary", null, null, 1), H("h2", "Read", "read", "book", "binary", null, null, 2),
      H("h3", "Steps", "steps", "steps", "amount", "steps", 1000, 3), H("h4", "Journal", "journal", "pen", "binary", null, null, 4)];
    if (weekly) s.habits.push(Object.assign(H("h5", "Gym", "gym", "dumbbell", "binary", null, null, 5), { cadence: "weekly" }));   // a weekly goal (3 sessions)
    s.habit_revisions = s.habits.map((h) => ({ habit_id: h.id, user_id: "U", effective_from: st, target: h.kind === "amount" ? 8000 : h.cadence === "weekly" ? 3 : 1, days: 127 }));
    s.habit_entries = (extra || []).map((e) => Object.assign({ user_id: "U", skipped: false, version: 1 }, e));
    s.habit_week_pauses = [];
    return s;
  };
}
// counts real openings of the shared health sheet (consent.js: dialog.bm-hc) at showModal
const HC_SPY = () => { window.__hcOpened = 0; const sm = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { if (this.classList.contains("bm-hc")) window.__hcOpened++; return sm.apply(this, arguments); }; };
async function open(b, o = {}) {
  const today = o.today || utcDay(o.clockAt != null ? o.clockAt : Date.now());
  const m = await member(b, Object.assign({ tester: true, reduced: true, seed: seedFor(today, o.entries, o.weekly) }, o));
  if (o.clockAt != null) await m.clock(o.clockAt);
  if (o.init) await m.page.addInitScript(o.init);
  if (o.before) await o.before(m);
  await m.page.goto(m.BASE + "/habits/" + (o.qs || ""));
  await m.page.waitForSelector(o.wait || ".hb-daypanel", { timeout: 15000 });
  await sleep(500);
  m.today = today;
  // what the page shows, sampled every 25 ms: toasts, and (when asked) a row's check state and the Daily XP figure
  if (o.sample !== false) await m.page.evaluate(() => {
    const S = window.__seen = { toasts: [], pressed: [], xp: [] };
    setInterval(() => {
      const t = document.querySelector(".hb-toast"); if (t && !t.hidden && S.toasts[S.toasts.length - 1] !== t.textContent) S.toasts.push(t.textContent);
      if (S.watch) { const r = [...document.querySelectorAll(".hb-row")].find((x) => x.textContent.includes(S.watch)); const c = r && r.querySelector(".hb-check"); if (c) S.pressed.push(c.getAttribute("aria-pressed")); }
      const dx = document.querySelector(".hb-daypanel .hb-dxp b");   // the panel's Daily XP figure, "70 / 105"
      const mt = dx && dx.textContent.match(/([\d,]+) \/ ([\d,]+)/); if (mt) S.xp.push(+mt[1].replace(/,/g, ""));
    }, 25);
  });
  return m;
}
const row = (p, name) => p.locator(".hb-row", { hasText: name }).first();
const entry = (m, id) => m.db.habit_entries.find((e) => e.habit_id === id && e.local_date === m.today) || { value: 0, version: 0 };
const calls = (m, fn) => m.log.filter((x) => x.path === "/rest/v1/rpc/" + fn).map((x) => JSON.parse(x.body || "{}"));
const seen = (p) => p.evaluate(() => window.__seen);
// a real tap at the control's place on screen (no waiting for it to be "ready", as a finger doesn't)
async function tapIn(p, loc) { await loc.evaluate((e) => e.scrollIntoView({ block: "center" })); await tap(p, loc); }   // (scrolled clear of the tab bar first)
// (a control off the screen, or under the tab bar or the Undo bar, is scrolled into view first, as a finger would: the
// Pixel aura panel is taller than the old members strip, so the lower rows start below the fold on a phone, and after a
// check-off the next row moves up to where the Undo bar floats over it)
async function tap(p, loc) {
  await loc.evaluate((e) => { const r = e.getBoundingClientRect(), bar = document.querySelector(".mb-tabs"), ub = document.querySelector(".mb-hbundo");
    const floor = Math.min(bar ? bar.getBoundingClientRect().top : innerHeight, ub && ub.getClientRects().length ? ub.getBoundingClientRect().top : innerHeight);
    if (r.top < 0 || r.bottom > floor) e.scrollIntoView({ block: "center" }); }, null, { timeout: 5000 });   // a missing control fails in 5 s
  const bx = await loc.boundingBox({ timeout: 5000 }); await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
}
async function settle(m, ms) { await sleep(ms || 300); await m.page.waitForFunction(() => !document.querySelector(".hb-busy, [aria-busy=true]"), null, { timeout: 10000 }).catch(() => {}); await sleep(200); }
const conflictToast = (s) => s.toasts.some((t) => /another device/i.test(t));
const noErrors = (m, label) => ok(!m.errors.length, label + ": no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
function contrast(fg, bg) {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v = +v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// every PushManager call the page makes, in window.__pm (H5 Track A / H8: push off means none at all)
const PM_SPY = () => {
  window.__pm = [];
  if (window.PushManager) for (const k of ["subscribe", "getSubscription", "permissionState"]) {
    const f = PushManager.prototype[k]; if (typeof f === "function") PushManager.prototype[k] = function () { window.__pm.push(k); return f.apply(this, arguments); };
  }
};

(async () => {
  const b = await chromium.launch();

  console.log("0. The stand-in (harness self-checks)");
  {
    const today = utcDay(Date.now()), sb = standIn({ tester: true, seed: seedFor(today, [{ habit_id: "h1", local_date: today, value: 1, version: 3 }]) });
    const tok = sb.session.access_token, H = { authorization: "Bearer " + tok, "content-type": "application/json" };
    const rpc = async (fn, args) => { const r = await sb.handle({ method: "POST", url: "https://bmreview.supabase.co/rest/v1/rpc/" + fn, headers: H, body: JSON.stringify(args || {}) }); return { status: r.status, body: JSON.parse(r.body) }; };
    let r = await rpc("habit_set_done", { p_habit: "h1", p_date: today, p_done: false, p_expected_version: 1 });
    ok(r.body.conflict === true && r.body.value === 1 && r.body.version === 3, "a stale-version habit_set_done is a conflict and changes nothing " + JSON.stringify(r.body).slice(0, 90));
    r = await rpc("habit_set_done", { p_habit: "h1", p_date: today, p_done: true, p_expected_version: 1 });
    ok(r.body.changed === false && !r.body.conflict, "asking for the state it already has: changed false, no conflict");
    r = await rpc("habit_set_done", { p_habit: "h2", p_date: L.addDays(today, 1), p_done: true, p_expected_version: 0 });
    ok(r.status === 400 && /future dates/.test(r.body.message), "a future date is refused with the migration's message (" + r.status + " " + r.body.message + ")");
    const req = "aaaaaaaa-0000-4000-8000-000000000001";
    await rpc("habit_add_amount", { p_habit: "h3", p_date: today, p_delta: 1000, p_request: req });
    r = await rpc("habit_add_amount", { p_habit: "h3", p_date: today, p_delta: 1000, p_request: req });
    ok(r.body.value === 1000 && r.body.replayed === true, "a retried quick add (same request id) counts once");
    sb.setRpcFail("habit_set_done", 1, 503);
    r = await rpc("habit_set_done", { p_habit: "h2", p_date: today, p_done: true, p_expected_version: 0 });
    const r2 = await rpc("habit_set_done", { p_habit: "h2", p_date: today, p_done: true, p_expected_version: 0 });
    ok(r.status === 503 && r2.status === 200 && r2.body.value === 1, "setRpcFail(fn, 1, 503): one failure, then it works");
    sb.setNow(Date.parse(L.addDays(today, 1) + "T00:00:05Z"));
    r = await rpc("habit_me");
    ok(r.body.today === L.addDays(today, 1), "setNow moves habit_me.today (" + r.body.today + ")");
    ok(r.body.access === true && r.body.tester === true && r.body.mode === "testers" && r.body.log_max === r.body.today && "tz_locked_until" in r.body && r.body.push_enabled === false,
      "habit_me carries access, mode, log_max, tz_locked_until and push_enabled " + JSON.stringify(r.body).slice(0, 120));
    // H12: an RPC the stand-in doesn't model is PostgREST's 404, and lands in errors (no silent 200 null)
    ok(!sb.errors.length, "no stand-in errors so far");
    r = await rpc("habit_not_a_function", { p_habit: "h1" });
    ok(r.status === 404 && r.body.code === "PGRST202", "an unmodelled RPC answers 404 PGRST202 (" + r.status + " " + r.body.code + ")");
    ok(sb.errors.length === 1 && /unknown RPC habit_not_a_function/.test(sb.errors[0]), "and is recorded in the harness errors " + JSON.stringify(sb.errors));
    // habit_status tells anyone only the mode, signed out too
    const anon = async (fn) => { const x = await sb.handle({ method: "POST", url: "https://bmreview.supabase.co/rest/v1/rpc/" + fn, headers: { "content-type": "application/json" }, body: "{}" }); return { status: x.status, body: JSON.parse(x.body) }; };
    r = await anon("habit_status");
    ok(r.status === 200 && JSON.stringify(r.body) === '{"mode":"testers"}', "habit_status returns only {mode} (the default is the staging mode, testers): " + JSON.stringify(r.body));
    r = await anon("habit_xp_state");
    ok(r.status === 401 && r.body.code === "42501", "signed out, other habit RPCs are refused (" + r.status + ")");
    r = await anon("habit_me");
    ok(r.status === 401 && r.body.code === "42501", "signed out, habit_me is refused too: it is granted to authenticated only (" + r.status + ")");
    const anonRows = await sb.handle({ method: "GET", url: "https://bmreview.supabase.co/rest/v1/habits?select=id", headers: {} });
    ok(anonRows.status === 401 && JSON.parse(anonRows.body).code === "42501", "signed out, a habit table read is 401 42501, not an empty list (" + anonRows.status + ")");
    // habit_me.tester is always the same as access (the migration's alias), whatever the mode
    sb.setMode("everyone"); sb.removeTester(sb.uid);
    let me0 = (await rpc("habit_me")).body;
    ok(me0.access === true && me0.tester === true, "mode everyone, not on the testers list: access and tester both true " + JSON.stringify({ access: me0.access, tester: me0.tester }));
    // mode members on staging admits invited members AND testers (the overlay's is_member_id)
    sb.setMode("members"); sb.setMember(sb.uid, false);
    me0 = (await rpc("habit_me")).body;
    ok(me0.access === false && me0.tester === false, "mode members, neither invited nor a tester: no access");
    sb.addTester(sb.uid);
    me0 = (await rpc("habit_me")).body;
    ok(me0.access === true && me0.tester === true, "mode members, a tester who isn't invited: access");
    sb.removeTester(sb.uid); sb.setMember(sb.uid, true);
    ok((await rpc("habit_me")).body.access === true, "mode members, an invited member: access");
    sb.addTester(sb.uid); sb.setMode("testers");
    // the mode: outside it every habit RPC says 'habits unavailable' and the tables are empty
    sb.setMode("testers"); sb.removeTester(sb.uid);
    r = await rpc("habit_set_done", { p_habit: "h2", p_date: L.addDays(today, 1), p_done: false });
    const me = await rpc("habit_me");
    const rows = await sb.handle({ method: "GET", url: "https://bmreview.supabase.co/rest/v1/habits?select=id", headers: H });
    ok(r.status === 403 && r.body.message === "habits unavailable" && me.body.access === false && rows.body === "[]", "mode 'testers' without the account: 'habits unavailable', access false, no habit rows (" + r.status + ")");
    sb.addTester(sb.uid);
    r = await rpc("habit_status");
    ok(r.body.mode === "testers" && (await rpc("habit_me")).body.access === true, "on the testers list: access again");
    sb.setMode("everyone");
    // a time-zone ceiling (log_max) below today has its own message
    sb.setLogMax(today);
    r = await rpc("habit_set_done", { p_habit: "h2", p_date: L.addDays(today, 1), p_done: false });
    ok(r.status === 400 && /time zone changed recently/.test(r.body.message), "a date above log_max: 'time zone changed recently: date not open yet' (" + r.body.message + ")");
    sb.setLogMax(null);
    // throttles
    sb.setRateLimit("writes", 2, 60000);
    await rpc("habit_set_done", { p_habit: "h4", p_date: L.addDays(today, 1), p_done: true });
    await rpc("habit_set_done", { p_habit: "h4", p_date: L.addDays(today, 1), p_done: false });
    r = await rpc("habit_set_done", { p_habit: "h4", p_date: L.addDays(today, 1), p_done: true });
    sb.advanceNow(61000);
    const r3 = await rpc("habit_set_done", { p_habit: "h4", p_date: L.addDays(today, 1), p_done: true });
    ok(r.body.message === "too many requests" && r3.status === 200, "the third write in a minute: 'too many requests'; a minute later it works (" + r.body.message + ", " + r3.status + ")");
    // response bytes are counted
    ok(sb.bytes.total > 1000 && sb.bytes.byPath["/rest/v1/rpc/habit_me"] > 0, "response bytes are counted (" + sb.bytes.total + " in total)");
    // a time zone change, like habit_save_settings / habit_log_max_for: a 12-hour lock, and for 26 hours log_max stops at
    // today in the zone with the earliest clock among the zones involved (chain rule)
    const dIn = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(sb.now()));
    const near = (iso, ms) => iso && Math.abs(Date.parse(iso) - ms) < 60000;
    sb.setNow(Date.parse(today + "T12:00:00Z")); sb.setRateLimit("writes", 200, 60000);
    r = await rpc("habit_save_settings", { p_time_zone: "Pacific/Kiritimati" });   // UTC+14: tomorrow there
    let meZ = (await rpc("habit_me")).body;
    ok(r.status === 200 && near(r.body.tz_locked_until, sb.now() + 12 * 36e5) && near(meZ.tz_locked_until, sb.now() + 12 * 36e5),
      "right after a zone change, habit_save_settings and habit_me report the 12-hour lock (" + r.body.tz_locked_until + ", " + meZ.tz_locked_until + ")");
    ok(meZ.today === dIn("Pacific/Kiritimati") && meZ.log_max === dIn("UTC") && meZ.log_max < meZ.today, "and log_max stops at today in the zone it left (" + meZ.log_max + " < " + meZ.today + ")");
    r = await rpc("habit_set_done", { p_habit: "h2", p_date: meZ.today, p_done: true });
    ok(r.status === 400 && /time zone changed recently/.test(r.body.message), "the new zone's today can't be logged yet (" + r.body.message + ")");
    r = await rpc("habit_save_settings", { p_time_zone: "America/New_York" });
    ok(r.status === 400 && r.body.message === "time zone changed recently" && sb.tzOf[sb.uid] === "Pacific/Kiritimati", "a second change inside 12 hours is refused and keeps the zone (" + r.body.message + ")");
    r = await rpc("habit_save_settings", { p_time_zone: "Pacific/Kiritimati", p_show_names: true });
    ok(r.status === 200, "saving the same zone again is not a change, even inside the lock (" + r.status + ")");
    sb.advanceNow(12 * 36e5 + 60000);
    meZ = (await rpc("habit_me")).body;
    ok(meZ.tz_locked_until === null && meZ.log_max === dIn("UTC"), "12 hours on: no lock, the ceiling still on (" + meZ.log_max + ")");
    r = await rpc("habit_save_settings", { p_time_zone: "Pacific/Honolulu" });       // UTC-10: the chain keeps the earliest clock
    ok(r.status === 200 && r.body.log_max === [dIn("Pacific/Honolulu"), dIn("UTC")].sort()[0] && near(r.body.tz_locked_until, sb.now() + 12 * 36e5),
      "a chained change: log_max is the earliest of the zones' todays (" + r.body.log_max + ") and a new lock");
    sb.advanceNow(26 * 36e5 + 60000);
    meZ = (await rpc("habit_me")).body;
    ok(meZ.tz_locked_until === null && meZ.log_max === meZ.today && meZ.today === dIn("Pacific/Honolulu"), "26 hours after the last change: log_max is today again (" + meZ.log_max + ")");
  }
  {
    // H12: consent: false -> habit_create raises consent_required until a health_consents row exists
    const today = utcDay(Date.now()), sb = standIn({ tester: true, consent: false, seed: seedFor(today) });
    const H = { authorization: "Bearer " + sb.session.access_token, "content-type": "application/json" };
    const rpc = async (fn, args) => { const r = await sb.handle({ method: "POST", url: "https://bmreview.supabase.co/rest/v1/rpc/" + fn, headers: H, body: JSON.stringify(args || {}) }); return { status: r.status, body: JSON.parse(r.body) }; };
    const p = { name: "Meal prep", template: "meal-prep", icon: "check", kind: "binary", cadence: "daily", days: 127, request_id: "bbbbbbbb-0000-4000-8000-000000000001" };
    let r = await rpc("habit_create", { p });
    ok(r.status === 400 && r.body.code === "P0001" && r.body.message === "consent_required" && sb.db.habits.length === 4, "consent: false: habit_create raises consent_required and creates nothing (" + r.status + " " + r.body.message + ")");
    const w = await sb.handle({ method: "POST", url: "https://bmreview.supabase.co/rest/v1/health_consents", headers: H, body: JSON.stringify({ policy_version: "test" }) });
    ok(w.status === 201 && sb.db.health_consents.length === 1 && sb.db.health_consents[0].user_id === sb.uid, "a health_consents write is stored for the account (" + w.status + ")");
    r = await rpc("habit_create", { p });
    const again = await rpc("habit_create", { p });
    const made = sb.db.habits.filter((h) => h.name === "Meal prep");
    ok(r.status === 200 && r.body.start_date === today && made.length === 1 && again.body.id === r.body.id, "after consent: created once, today, and a retried request id returns the same habit");
    ok(sb.db.habit_revisions.some((x) => x.habit_id === r.body.id && x.effective_from === today && x.target === 1), "with its first revision from today");
    // archive, undo the archive, then delete
    r = await rpc("habit_archive", { p_habit: made[0].id });
    ok(r.body.archived_on === L.addDays(today, 1), "habit_archive stops it from tomorrow");
    r = await rpc("habit_unarchive", { p_habit: made[0].id });
    ok(r.status === 200 && made[0].archived_on === null, "habit_unarchive on the same day restores it");
    const v0 = made[0].version;
    r = await rpc("habit_unarchive", { p_habit: made[0].id });
    ok(r.status === 200 && r.body.id === made[0].id && r.body.archived_on === null && r.body.version === v0 && made[0].version === v0 && r.body.xp && typeof r.body.xp.total === "number",
      "habit_unarchive on an active habit (a repeated Undo): success with nothing changed, like the migration " + JSON.stringify(r.body).slice(0, 90));
    await rpc("habit_set_done", { p_habit: made[0].id, p_date: today, p_done: true });
    r = await rpc("habit_delete", { p_habit: made[0].id });
    ok(r.body.deleted === true && !sb.db.habits.some((h) => h.id === made[0].id) && !sb.db.habit_entries.some((e) => e.habit_id === made[0].id), "habit_delete removes the habit and its check-ins");
    r = await rpc("habit_delete", { p_habit: made[0].id });
    ok(r.status === 500 && r.body.message === "habit not found", "deleting it again: 'habit not found' (PostgREST answers P0002 with " + r.status + ")");
    // lifetime stats over the days before a Monday, with logic.js's rules
    const mon = L.weekStart(today), d1 = L.addDays(mon, -2), d2 = L.addDays(mon, -3);
    ["h1", "h2", "h4"].forEach((id) => { sb.db.habit_entries.push({ habit_id: id, user_id: sb.uid, local_date: d1, value: 1, skipped: false, version: 1 }); });
    sb.db.habit_entries.push({ habit_id: "h1", user_id: sb.uid, local_date: d2, value: 1, skipped: false, version: 1 }, { habit_id: "h1", user_id: sb.uid, local_date: mon, value: 1, skipped: false, version: 1 });
    sb.db.habit_entries.push({ habit_id: "h3", user_id: sb.uid, local_date: d1, value: 9000, skipped: false, version: 1 });
    r = await rpc("habit_lifetime_stats", { p_before: mon });
    ok(r.body.before === mon && r.body.checks === 5 && r.body.perfect_days === 1 && r.body.rounded_week === true && r.body.week_met === false,
      "habit_lifetime_stats counts only days before " + mon + ": " + JSON.stringify(r.body));
    r = await rpc("habit_lifetime_stats", { p_before: L.addDays(mon, 1) });
    ok(r.status === 400 && r.body.code === "22023", "habit_lifetime_stats refuses a p_before that isn't a Monday");
    ok(!sb.errors.length, "no stand-in errors " + JSON.stringify(sb.errors));
  }

  console.log("1. Check and Undo end on the last intent (600 ms latency)");
  {
    // tap the check, then the bar's Undo 150 ms later: the Undo waits for the check's answer and uses its version
    const m = await open(b); const p = m.page;
    m.setLatency("habit_set_done", 600);
    await p.evaluate(() => { window.__seen.watch = "Take creatine"; });
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await sleep(150);
    await tap(p, p.locator(".mb-hbundo button"));
    await settle(m, 1500);
    const s = await seen(p);
    ok(entry(m, "h1").value === 0, "check, then Undo 150 ms later: the database ends not done (value " + entry(m, "h1").value + ")");
    ok(!conflictToast(s), "no 'Changed on another device' (toasts: " + JSON.stringify(s.toasts) + ")");
    ok(await row(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "false", "the row shows not done");
    ok(JSON.stringify(calls(m, "habit_set_done").map((c) => [c.p_done, c.p_expected_version])) === "[[true,0],[false,1]]", "sent one at a time, the Undo with the check's version: " + JSON.stringify(calls(m, "habit_set_done").map((c) => [c.p_done, c.p_expected_version])));
    noErrors(m, "check then Undo");
    await m.ctx.close();
  }
  {
    // done, Undo (the bar), done again, quickly: ends done
    const m = await open(b); const p = m.page;
    m.setLatency("habit_set_done", 600);
    await tap(p, row(p, "Read").locator(".hb-check")); await sleep(120);
    await tap(p, p.locator(".mb-hbundo button")); await sleep(120);
    await tap(p, row(p, "Read").locator(".hb-check"));
    await settle(m, 2000);
    const s = await seen(p);
    ok(entry(m, "h2").value === 1 && await row(p, "Read").locator(".hb-check").getAttribute("aria-pressed") === "true", "done, Undo, done quickly: ends done in the database and on screen (value " + entry(m, "h2").value + ")");
    ok(!conflictToast(s), "no conflict notice");
    noErrors(m, "done/undo/done");
    await m.ctx.close();
  }
  {
    // keyboard: five Enter presses on the focused check (Enter still fires while a save is on its way)
    const m = await open(b); const p = m.page;
    m.setLatency("habit_set_done", 600);
    await row(p, "Journal").locator(".hb-check").focus();
    for (let i = 0; i < 5; i++) { await p.keyboard.press("Enter"); await sleep(40); }
    await settle(m, 2500);
    const s = await seen(p);
    ok(entry(m, "h4").value === 1, "five Enter presses on the focused check: ends done (value " + entry(m, "h4").value + ", " + calls(m, "habit_set_done").length + " saves)");
    ok(!conflictToast(s), "five Enter presses: no conflict notice (toasts: " + JSON.stringify(s.toasts) + ")");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("hb-check")), "focus stays on the check");
    noErrors(m, "keyboard repeats");
    await m.ctx.close();
  }

  {
    // a weekly goal on its own page: Log a session, then its "Logged today · Undo" 150 ms later (the tap must not be lost
    // while the first save is on its way)
    const m = await open(b, { weekly: true, qs: "?view=habit&habit=h5", wait: "[data-act=session]" }); const p = m.page;
    m.setLatency("habit_set_done", 600);
    await tapIn(p, p.locator("[data-act=session]").first()); await sleep(150);
    const mid = await p.locator("[data-act=session]").first().textContent();
    await tapIn(p, p.locator("[data-act=session]").first());
    await settle(m, 1500);
    const s = await seen(p);
    ok(/Logged today/.test(mid) && entry(m, "h5").value === 0 && /Log a session/.test(await p.locator("[data-act=session]").first().textContent()), "weekly: Log a session, then Undo 150 ms later: ends not logged (value " + entry(m, "h5").value + ", sent " + JSON.stringify(calls(m, "habit_set_done").map((c) => [c.p_done, c.p_expected_version])) + ")");
    ok(!conflictToast(s), "weekly log then Undo: no conflict notice");
    noErrors(m, "weekly log then Undo");
    await m.ctx.close();
  }

  console.log("2. 'Changed on another device' only for a real second writer");
  {
    const m = await open(b, { entries: [{ habit_id: "h2", local_date: utcDay(Date.now()), value: 0, version: 1 }, { habit_id: "h3", local_date: utcDay(Date.now()), value: 6000, version: 1 }] }); const p = m.page;
    // another device checked Read and took it back (version 1 -> 3); this page still has version 1
    const e = entry(m, "h2"); e.version += 2;
    await tap(p, row(p, "Read").locator(".hb-check"));
    await settle(m, 600);
    let s = await seen(p);
    ok(conflictToast(s) && entry(m, "h2").value === 0, "binary: a tap sent with an old version after another device's change shows the notice and keeps the server's state");
    // another device changed the steps (6,000 -> 7,000); an exact amount typed here with the old version is refused
    const st = entry(m, "h3"); st.value = 7000; st.version += 1;
    await p.evaluate(() => { window.__seen.toasts = []; });
    await row(p, "Steps").locator("[data-act=editamt]").click();
    await p.fill(".hb-amtedit input", "9500"); await p.click(".hb-amtedit button[type=submit]");
    await settle(m, 600);
    s = await seen(p);
    ok(conflictToast(s) && entry(m, "h3").value === 7000 && /7,000/.test(await row(p, "Steps").textContent()), "amount: Edit amount over another device's change shows the notice and the server's 7,000");
    noErrors(m, "real conflicts");
    await m.ctx.close();
  }

  {
    // the same device: Skip today, then the check 150 ms later while the skip is on its way. The check waits for the
    // skip's answer and uses its version: done, and no false 'Changed on another device'
    const m = await open(b, { qs: "?view=habit&habit=h1", wait: "[data-act=skip]" }); const p = m.page;
    m.setLatency("habit_set_skip", 600);
    await tapIn(p, p.locator("[data-act=skip]").first()); await sleep(150);
    await tapIn(p, p.locator(".hb-check").first());
    await settle(m, 1500);
    const s = await seen(p), e = entry(m, "h1");
    ok(e.value === 1 && !e.skipped && !conflictToast(s), "Skip today, then the check 150 ms later: ends done, no conflict notice (value " + e.value + ", skipped " + !!e.skipped + ", toasts " + JSON.stringify(s.toasts) + ")");
    noErrors(m, "skip then check");
    await m.ctx.close();
  }

  console.log("3. Rapid quick adds are all counted");
  {
    const m = await open(b); const p = m.page;
    m.setLatency("habit_add_amount", 600);
    const plus = row(p, "Steps").locator(".hb-plus");
    await plus.evaluate((e) => e.scrollIntoView({ block: "center" }));   // (below the panel on a phone: in view first, as a finger would)
    const bx = await plus.boundingBox();
    for (let i = 0; i < 6; i++) { await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); await sleep(50); }
    const mid = await row(p, "Steps").locator("[data-act=editamt]").evaluate((x) => ({ dis: x.getAttribute("aria-disabled"), t: x.textContent }));
    ok(mid.dis === "true" && /Saving/.test(mid.t), "while a quick add is on its way, Edit amount is unavailable and says Saving… (" + JSON.stringify(mid) + ")");
    await settle(m, 2200);
    ok(entry(m, "h3").value === 6000, "6 taps of +1,000 within 300 ms: the database has 6,000 (" + entry(m, "h3").value + ")");
    ok(/6,000 \/ 8,000/.test(await row(p, "Steps").textContent()), "the screen reads 6,000 / 8,000 after settling");
    ok(calls(m, "habit_add_amount").length <= 3, "taps made during a save are sent together (" + calls(m, "habit_add_amount").map((c) => c.p_delta).join(", ") + ")");
    noErrors(m, "quick adds");
    await m.ctx.close();
  }

  console.log("4. A background refresh during a write never flips the row back");
  {
    const m = await open(b, { clockAt: Date.now() }); const p = m.page;
    await m.advance(61000);                                       // (the page reloads on focus only after 60 s, H3)
    m.setLatency("habit_set_done", { before: 600 });              // the write lands late: a reload in between doesn't have it yet
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await p.evaluate(() => { window.__seen.watch = "Take creatine"; window.__seen.pressed = []; });
    await sleep(100);
    const loads = m.log.filter((x) => x.path === "/rest/v1/habit_entries").length;
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await settle(m, 1500);
    ok(m.log.filter((x) => x.path === "/rest/v1/habit_entries").length > loads, "the visibility change reloaded the history while the write was on its way");
    const s = await seen(p);
    ok(s.pressed.length > 20 && !s.pressed.includes("false"), "sampled every 25 ms: the check never went back to not done (" + s.pressed.length + " samples, " + (s.pressed.filter((x) => x === "false").length) + " false)");
    ok(entry(m, "h1").value === 1, "the database ends done");
    noErrors(m, "refresh during a write");
    await m.ctx.close();
  }

  console.log("5. XP on screen never goes backwards across habits");
  {
    const m = await open(b); const p = m.page;
    m.setLatency("habit_set_done", (a) => (a.p_habit === "h1" ? 900 : 300));
    await tap(p, row(p, "Take creatine").locator(".hb-check")); await sleep(50);
    await tap(p, row(p, "Read").locator(".hb-check"));
    await settle(m, 1800);
    await sleep(600);
    const s = await seen(p), xs = s.xp, back = xs.findIndex((v, i) => i && v < xs[i - 1]);
    ok(back < 0, "Daily XP sampled every 25 ms never decreases (" + [...new Set(xs)].join(" -> ") + ")");
    ok(xs[xs.length - 1] === 70 && entry(m, "h1").value === 1 && entry(m, "h2").value === 1, "and ends at the stand-in's 70 (" + xs[xs.length - 1] + ")");
    noErrors(m, "XP order");
    await m.ctx.close();
  }

  console.log("6. A failed save");
  {
    const m = await open(b); const p = m.page;
    m.setRpcFail("habit_set_done", 1, 503);
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await settle(m, 600);
    const r = row(p, "Take creatine"), err = await r.locator(".hb-err").textContent().catch(() => "");
    ok(!(await p.locator(".mb-hbundo").count()), "no Undo bar after the save failed");
    ok(await r.locator(".hb-check").getAttribute("aria-pressed") === "false", "the row is back to not done");
    ok(/Not saved/.test(err) && !/upstream|down/i.test(err), "friendly copy, no server text: " + JSON.stringify(err.trim()));
    await r.locator("[data-act=retry]").click();
    await settle(m, 600);
    ok(entry(m, "h1").value === 1 && await row(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "true" && !(await row(p, "Take creatine").locator(".hb-err").count()), "Retry saves it");
    await m.ctx.close();
  }

  console.log("7. A page left open past midnight");
  {
    const mid = new Date(); mid.setUTCHours(0, 0, 0, 0);
    const T = mid.getTime() - 20000, oldDay = utcDay(T), newDay = utcDay(mid.getTime());   // 23:59:40 in the account's zone (UTC)
    // (a) left alone: the 30 s check moves Today on, with no visibility change
    {
      const m = await open(b, { clockAt: T, sample: false }); const p = m.page;
      ok(await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(oldDay), "before midnight: " + await p.textContent(".mb-hbdate .mb-dlong"));
      await m.advance(40000);
      await sleep(1500);
      ok(await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(newDay), "40 s later, no reload or visibility change: the heading shows " + await p.textContent(".mb-hbdate .mb-dlong"));
      ok(/new day/i.test(await p.locator(".hb-toast").textContent().catch(() => "")), "and says it's a new day");
      ok(await p.locator(`.hb-check[data-d="${newDay}"]`).count() > 0 && !(await p.locator(`.hb-check[data-d="${oldDay}"]`).count()), "the rows are the new day's");
      noErrors(m, "midnight timer");
      await m.ctx.close();
    }
    // (b) a tap on the old day's row just after midnight (before the next 30 s check) is not logged to the old date
    {
      const m = await open(b, { clockAt: T, sample: false }); const p = m.page;
      await p.clock.pauseAt(mid.getTime() - 5000);
      m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      const old = row(p, "Take creatine").locator(".hb-check");
      ok(await old.getAttribute("data-d") === oldDay, "00:00:02, the old day still on screen");
      await tap(p, old);
      await sleep(1200);
      ok(!calls(m, "habit_set_done").some((c) => c.p_date === oldDay), "the tap sent nothing for " + oldDay + " (" + JSON.stringify(calls(m, "habit_set_done")) + ")");
      ok(await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(newDay), "and Today moved on to " + await p.textContent(".mb-hbdate .mb-dlong"));
      noErrors(m, "tap after midnight");
      await m.ctx.close();
    }
    // (c) the other writes on the old day's rows just after midnight: Unskip, and an Edit amount form opened before it
    {
      const m = await open(b, { clockAt: T, sample: false, entries: [{ habit_id: "h1", local_date: oldDay, value: 0, skipped: true }, { habit_id: "h3", local_date: oldDay, value: 2000 }] }); const p = m.page;
      await row(p, "Steps").locator("[data-act=editamt]").click();
      await p.fill(".hb-amtedit input", "5000");
      await p.clock.pauseAt(mid.getTime() - 5000); m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      await p.click(".hb-amtedit button[type=submit]"); await sleep(1200);
      ok(!calls(m, "habit_set_amount").some((c) => c.p_date === oldDay) && await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(newDay), "Edit amount saved at 00:00:02: nothing written to " + oldDay + " (" + JSON.stringify(calls(m, "habit_set_amount")) + "), Today moved on");
      await m.ctx.close();
    }
    {
      const m = await open(b, { clockAt: T, sample: false, entries: [{ habit_id: "h1", local_date: oldDay, value: 0, skipped: true }] }); const p = m.page;
      await p.clock.pauseAt(mid.getTime() - 5000); m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      const un = p.locator("[data-act=unskip]").first();
      ok(await un.getAttribute("data-d") === oldDay, "00:00:02, the old day's Unskip still on screen");
      await tapIn(p, un); await sleep(1200);
      ok(!calls(m, "habit_set_skip").some((c) => c.p_date === oldDay) && await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(newDay), "Unskip at 00:00:02: nothing written to " + oldDay + " (" + JSON.stringify(calls(m, "habit_set_skip")) + "), Today moved on");
      noErrors(m, "old-day writes after midnight");
      await m.ctx.close();
    }
    // (d) back to the page on a new day: Today moves on and this device's reminder status is checked again, as before
    // (with push on: pushReady and habit_config.push_enabled; while push is off the device is never checked, section 12)
    {
      const spy = () => { let hp; Object.defineProperty(window, "HabitPush", { configurable: true, get() { return hp; }, set(v) { const c = v.check; v.check = function () { window.__pushChecks = (window.__pushChecks || 0) + 1; return c.apply(this, arguments); }; hp = v; } }); };
      const m = await open(b, { clockAt: T, sample: false, init: spy, pushReady: true, pushEnabled: true }); const p = m.page;
      await p.clock.pauseAt(mid.getTime() - 5000); m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      const n0 = await p.evaluate(() => window.__pushChecks || 0);
      await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await sleep(1000);
      const n1 = await p.evaluate(() => window.__pushChecks || 0);
      ok(n0 > 0 && n1 > n0 && await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(newDay), "visible again after midnight: Today moves on and the device check runs again (" + n0 + " -> " + n1 + ")");
      noErrors(m, "visible on a new day");
      await m.ctx.close();
    }
  }

  console.log("8. Member-layout smoke: create, tick, Undo, Progress");
  {
    const m = await open(b, { sample: false }); const p = m.page;
    const checkins = async () => +((await p.textContent(".hb-counters")).match(/([\d,]+)\s*Check-ins/) || [0, -1])[1];
    // Progress renders after the view switch; wait (up to 5 s) for the count to reach the expected value, then read it
    const checkinsWhen = async (want) => { await p.waitForSelector(".hb-counters"); for (let i = 0; i < 25 && await checkins() !== want; i++) await sleep(200); return checkins(); };
    await p.click(".mb-addbtn"); await sleep(600);
    await p.locator(".mb-tpl", { hasText: "screen time" }).click(); await sleep(400);
    await p.click(".mb-hbform button[type=submit]");
    await p.waitForSelector(".hb-row:has-text('screen time')", { timeout: 8000 }).catch(() => {});
    await settle(m, 400);
    const made = m.db.habits.find((h) => /screen time/.test(h.name));
    ok(!!made && calls(m, "habit_create").length === 1 && made.start_date === m.today && await row(p, "screen time").count() === 1, "create: one habit_create, the habit starts today and is on Today");
    await tapIn(p, row(p, "screen time").locator(".hb-check")); await settle(m, 500);
    const e1 = m.db.habit_entries.find((e) => made && e.habit_id === made.id && e.local_date === m.today);
    ok(e1 && e1.value === 1 && await row(p, "screen time").locator(".hb-check").getAttribute("aria-pressed") === "true", "tick: saved done and shown done");
    await tapIn(p, p.locator(".mb-hbundo button")); await settle(m, 500);
    ok(e1 && e1.value === 0 && await row(p, "screen time").locator(".hb-check").getAttribute("aria-pressed") === "false", "Undo: back to not done in the database and on screen");
    await p.click(".mb-hbseg a[data-nav=progress]");
    const c0 = await checkinsWhen(0);
    await p.click(".mb-hbseg a[data-nav=today]").catch(() => p.goto(m.BASE + "/habits/")); await p.waitForSelector(".hb-daypanel"); await sleep(400);
    await tapIn(p, row(p, "screen time").locator(".hb-check")); await settle(m, 500);
    await p.click(".mb-hbseg a[data-nav=progress]");
    const c1 = await checkinsWhen(1);
    ok(c0 === 0 && c1 === 1, "Progress counts the check-in: " + c0 + " after Undo, " + c1 + " after ticking again");
    noErrors(m, "member smoke (and no unmodelled RPCs)");
    await m.ctx.close();
  }

  console.log("9. Turning it on for the public (H7): the live site, by the database's Habits mode");
  {
    const PUB = "sb_publishable_vQnkT9sdxx17pyusUjBbCw_k59_JtcD";            // the production publishable key (auth.js)
    const FORBIDDEN = /test site|approved test|habits test|bodymath test|\(test\)|private test/i;
    const UNAVAILABLE = /Habits isn.t available right now\./, SIGNIN = /Sign in to track your habits\. It.s free\./;
    const TESTERS_IN = /Habits is open to a small group of testers right now\. Sign in if you.re one of them\./;
    const TESTERS_NO = /Habits isn.t on for this account yet\. It.s open to a small group of testers right now\./;
    // open /habits/ on www.bodymath.io (HABITS_MODE=live) and wait for the gate or Today
    const live = async (o) => {
      const today = utcDay(Date.now());
      const m = await member(b, Object.assign({ live: true, reduced: true, seed: seedFor(today) }, o));
      await m.page.goto(m.BASE + (o.path || "/habits/"));
      await m.page.waitForSelector(o.wait || "#habits .hb-gate, .hb-daypanel", { timeout: 15000 }).catch(() => {});
      await sleep(900);
      m.text = (await m.page.textContent("#habits").catch(() => "")) || "";
      m.tabs = await m.page.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent).join(","));
      return m;
    };
    const statusCalls = (m) => m.log.filter((x) => x.path === "/rest/v1/rpc/habit_status");
    const hasForm = (p) => p.evaluate(() => !!document.querySelector("#habits input[type=email], #habits [data-act=google], #habits form"));

    let m = await live({ mode: "everyone" });
    const shown = await m.page.evaluate(() => ({ title: document.title, body: document.body.innerText, chip: [...document.querySelectorAll(".mb-testchip, .hb-test, .hb-titlechip")].some((e) => e.offsetParent !== null || e.getClientRects().length > 0),
      host: location.hostname, env: window.BM_HABITS_ENV, staging: window.BMAuth && window.BMAuth.staging }));
    ok(shown.host === "www.bodymath.io" && shown.env && shown.env.live === true && shown.staging === false && !!(await m.page.$(".hb-daypanel")) && /Habits/.test(m.tabs),
      "live (env {enabled, live}), mode everyone: a member sees Today and the Habits tab (tabs " + m.tabs + ")");
    ok(shown.title === "Habits | Bodymath.io" && !/\(test\)/i.test(shown.title), "live: the title is '" + shown.title + "'");
    ok(!FORBIDDEN.test(shown.body) && !shown.chip, "live: no test branding on screen and no Test marker");
    ok(m.log.some((x) => /^\/rest\/v1\/rpc\/habit_me$/.test(x.path)), "live: Habits asked the production project (habit_me)");
    noErrors(m, "live, everyone");
    await m.ctx.close();

    m = await live({ mode: "off" });
    ok(UNAVAILABLE.test(m.text) && !(await m.page.$(".hb-daypanel")) && !/Habits/.test(m.tabs), "live, mode off, signed in: 'Habits isn’t available right now.', no Today, no Habits tab (tabs " + (m.tabs || "none") + ")");
    noErrors(m, "live, off, signed in");
    await m.ctx.close();

    m = await live({ mode: "off", signedIn: false });
    const sc = statusCalls(m);
    ok(UNAVAILABLE.test(m.text) && !(await hasForm(m.page)), "live, mode off, signed out: 'Habits isn’t available right now.', no sign-in form, no email field");
    ok(sc.length === 1 && sc[0].apikey === PUB && (sc[0].auth === null || sc[0].auth === "Bearer " + PUB),
      "signed out: exactly one habit_status call, with the publishable key only (" + sc.length + " call(s), auth " + (sc[0] && sc[0].auth ? sc[0].auth.slice(0, 20) + "…" : sc[0] && sc[0].auth) + ")");
    ok(!m.log.some((x) => x.path === "/rest/v1/rpc/habit_me"), "signed out: habit_me is never asked");
    noErrors(m, "live, off, signed out");
    await m.ctx.close();

    m = await live({ mode: "testers", signedIn: false });
    ok(TESTERS_IN.test(m.text) && await hasForm(m.page), "live, mode testers, signed out: the sign-in gate with the testers line");
    await m.ctx.close();
    m = await live({ mode: "everyone", signedIn: false });
    ok(SIGNIN.test(m.text) && !TESTERS_IN.test(m.text) && await hasForm(m.page) && !FORBIDDEN.test(m.text), "live, mode everyone, signed out: 'Sign in to track your habits. It’s free.'");
    await m.ctx.close();
    { // H8: the installed app (display-mode standalone) has its own sign-in: the email code, with that said in its words
      const STANDALONE = "Your Home Screen app has its own sign-in. We’ll email you a 6-digit code.";
      const mm = await member(b, { live: true, reduced: true, mode: "everyone", signedIn: false, seed: seedFor(utcDay(Date.now())) });
      await mm.page.addInitScript(() => {
        const mq = window.matchMedia.bind(window);
        window.matchMedia = (q) => /display-mode:\s*standalone/.test(q)
          ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
          : mq(q);
      });
      await mm.page.goto(mm.BASE + "/habits/"); await mm.page.waitForSelector("#habits .hb-gate", { timeout: 15000 }).catch(() => {}); await sleep(900);
      const g = await mm.page.evaluate(() => ({ help: [...document.querySelectorAll("#habits .hb-gate .hb-help")].map((e) => e.textContent.trim()),
        google: !!document.querySelector("#habits [data-act=google]"), email: !!document.querySelector("#hb-otp-email") }));
      ok(g.help.includes(STANDALONE) && !g.google && g.email,
        "installed app (display-mode standalone), signed out: '" + STANDALONE + "', the email-code form and no Google button (help: " + JSON.stringify(g.help) + ")");
      noErrors(mm, "installed app, signed out");
      await mm.ctx.close();
    }
    { // habit_status answering 500: the normal sign-in gate (no dead end)
      const mm = await member(b, { live: true, reduced: true, mode: "off", signedIn: false, seed: seedFor(utcDay(Date.now())) });
      mm.setRpcFail("habit_status", 5, 500);
      await mm.page.goto(mm.BASE + "/habits/"); await mm.page.waitForSelector("#habits .hb-gate", { timeout: 15000 }).catch(() => {}); await sleep(900);
      const t = await mm.page.textContent("#habits");
      ok(SIGNIN.test(t) && await hasForm(mm.page) && statusCalls(mm).length >= 1, "habit_status 500, signed out: the normal sign-in gate");
      await mm.ctx.close();
    }

    m = await live({ mode: "testers", tester: false });
    ok(TESTERS_NO.test(m.text) && !/Habits/.test(m.tabs) && !(await m.page.$(".hb-daypanel")), "live, mode testers, a signed-in non-tester: the testers no-access copy and no Habits tab (tabs " + (m.tabs || "none") + ")");
    noErrors(m, "live, testers, non-tester");
    await m.ctx.close();
    m = await live({ mode: "testers", tester: true });
    ok(!!(await m.page.$(".hb-daypanel")) && /Habits/.test(m.tabs), "live, mode testers, a tester: Today and the Habits tab");
    await m.ctx.close();

    m = await live({ mode: "everyone", env: null });
    ok(UNAVAILABLE.test(m.text) && !(await m.page.$(".hb-daypanel")) && !statusCalls(m).length && !m.log.some((x) => x.path === "/rest/v1/rpc/habit_me"),
      "HABITS_MODE=off (env 404) on the live site: 'Habits isn’t available right now.' and the database isn't asked");
    await m.ctx.close();
  }

  console.log("10. Setting up and editing habits (H1): errors, first run, consent, drafts");
  {
    // the test hooks don't overwrite each other: errors.js's errText and app.js's state and render
    const m = await open(b, { sample: false }); const p = m.page;
    const hooks = await p.evaluate(() => ({ e: typeof (window.__habits || {}).errText, s: typeof (window.__habits || {}).state, r: typeof (window.__habits || {}).render }));
    ok(hooks.e === "function" && hooks.s === "function" && hooks.r === "function", "window.__habits.errText, .state and .render are all functions " + JSON.stringify(hooks));
    // a save the server refuses with the time zone ceiling: its own copy, never the raw message
    m.setRpcFail("habit_set_done", 1, 400, { code: "22023", message: "time zone changed recently: date not open yet", details: null, hint: null });
    await tap(p, row(p, "Read").locator(".hb-check"));
    await settle(m, 600);
    const err = (await row(p, "Read").locator(".hb-err").textContent().catch(() => "")).trim();
    ok(/^You changed time zone recently\. You can check this day off in a few hours\./.test(err) && !/date not open yet/.test(await p.textContent("body")), "habit_set_done 'time zone changed recently: date not open yet': '" + err + "'");
    await m.ctx.close();
  }
  {
    // first run on a device whose time zone is an offset ('+00:00', which the database refuses): Today, on UTC
    const offset = () => { const R = Intl.DateTimeFormat.prototype.resolvedOptions, dflt = R.call(new Intl.DateTimeFormat()).timeZone;
      Intl.DateTimeFormat.prototype.resolvedOptions = function () { const o = R.call(this); if (o.timeZone === dflt) o.timeZone = "+00:00"; return o; }; };
    const m = await member(b, { tester: true, reduced: true, noSettings: true, seed: seedFor(utcDay(Date.now())) });
    await m.page.addInitScript(offset);
    await m.page.goto(m.BASE + "/habits/"); await m.page.waitForSelector(".hb-daypanel, #habits .hb-gate", { timeout: 15000 }).catch(() => {}); await sleep(600);
    const sent = calls(m, "habit_save_settings").map((c) => c.p_time_zone);
    ok(await m.page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) === "+00:00", "(the device reports '+00:00')");
    ok(!!(await m.page.$(".hb-daypanel")) && JSON.stringify(sent) === '["UTC"]' && !/invalid time zone|isn.t supported/i.test(await m.page.textContent("body")), "first run with '+00:00': Today, habit_save_settings sent 'UTC' once " + JSON.stringify(sent));
    noErrors(m, "first run, offset zone");
    await m.ctx.close();
  }
  {
    // the database refuses the device's zone anyway: one more try on UTC, then Today
    const m = await member(b, { tester: true, reduced: true, noSettings: true, timezoneId: "Europe/Berlin", seed: seedFor(utcDay(Date.now())) });
    m.setRpcFail("habit_save_settings", 1, 400, { code: "22023", message: "invalid time zone", details: null, hint: null });
    await m.page.goto(m.BASE + "/habits/"); await m.page.waitForSelector(".hb-daypanel, #habits .hb-gate", { timeout: 15000 }).catch(() => {}); await sleep(600);
    const sent = calls(m, "habit_save_settings").map((c) => c.p_time_zone), dev = await m.page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    ok(!!(await m.page.$(".hb-daypanel")) && sent.length === 2 && sent[1] === "UTC" && !/invalid time zone|isn.t supported/i.test(await m.page.textContent("body")),
      "first run, 'invalid time zone' for the device's zone (" + dev + "): retried once on UTC and Today shows " + JSON.stringify(sent));
    await m.ctx.close();
  }
  {
    // the sign-in gate: Supabase's OTP throttle (code and message) reads 'Too many codes requested…', never the raw text
    const m = await member(b, { tester: true, reduced: true, mode: "everyone", signedIn: false, seed: seedFor(utcDay(Date.now())),
      otpError: { code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 37 seconds.", status: 429 } });
    const p = m.page;
    await p.goto(m.BASE + "/habits/"); await p.waitForSelector("#hb-otp-email", { timeout: 15000 }); await sleep(400);
    await p.fill("#hb-otp-email", "member@example.com"); await p.click("[data-form=otp-email] button[type=submit]"); await sleep(1200);
    const t = await p.textContent("#habits");
    ok(/Too many codes requested\. Wait a minute and try again\./.test(t) && !/security purposes|37 seconds/.test(t), "OTP throttle on the sign-in gate: the wait-a-minute copy, no raw text");
    await m.ctx.close();
  }
  {
    // health consent (X6) on create: consent_required keeps the form and says why; no sheet on this page -> nothing written.
    // Since X6 merged, auth.js has the shared sheet (BMAuth.healthConsent) on every page, so the page without one is
    // made here by taking it off BMAuth (the sheet itself: the next block)
    const noSheet = () => { let A; Object.defineProperty(window, "BMAuth", { configurable: true, get() { return A; }, set(v) { A = v; if (v) delete v.healthConsent; } }); };
    const m = await open(b, { sample: false, consent: false, init: noSheet }); const p = m.page;
    await p.click(".mb-addbtn"); await sleep(500);
    await p.click(".mb-hbown"); await sleep(400);
    await p.fill("#hb-name", "Take creatine daily"); await sleep(200);
    await p.click(".mb-hbform button[type=submit]"); await sleep(1200);
    const t = await p.textContent("#habits");
    ok(/Habits needs your OK to store health info\. Your habit wasn.t saved\./.test(t) && !/consent_required/.test(t), "consent_required: the consent line, never the code");
    ok(!m.db.habits.some((h) => h.name === "Take creatine daily") && !m.db.health_consents.length && /Take creatine daily/.test(await p.textContent(".mb-hbform")), "nothing written and the form still has the name");
    await m.ctx.close();
  }
  {
    // with the REAL shared health sheet (BMAuth.healthConsent -> consent.js, dialog.bm-hc): 'Not now' writes nothing and
    // keeps the form; Save again opens the sheet again, and 'I agree' stores consent and sends the SAME habit_create once
    // more (same request id), with no third tap. Sheet openings are counted at showModal on dialog.bm-hc.
    const m = await open(b, { sample: false, consent: false, init: HC_SPY }); const p = m.page;
    await p.click(".mb-addbtn"); await sleep(500);
    await p.click(".mb-hbown"); await sleep(400);
    await p.fill("#hb-name", "Take creatine daily"); await sleep(200);
    await p.click(".mb-hbform button[type=submit]");
    await p.waitForSelector("dialog.bm-hc[open] [data-hc=later]", { timeout: 8000 }).catch(() => {});
    ok(await p.evaluate(() => window.__hcOpened) === 1 && await p.locator("dialog.bm-hc[open]").count() === 1, "first Save: the real health sheet (dialog.bm-hc) opens, once (" + await p.evaluate(() => window.__hcOpened) + " openings)");
    await p.click("dialog.bm-hc [data-hc=later]", { timeout: 3000 }).catch(() => {}); await sleep(1200);
    const cr0 = calls(m, "habit_create");
    ok(await p.evaluate(() => window.__hcOpened) === 1 && !(await p.locator("dialog.bm-hc").count()) && !m.db.habits.some((h) => h.name === "Take creatine daily") && !m.db.health_consents.length && cr0.length === 1 &&
      /Habits needs your OK/.test(await p.textContent("#habits")) && /Take creatine daily/.test(await p.textContent(".mb-hbform")),
      "'Not now': the sheet closed, nothing written (no health_consents row, no habit), the form keeps the name, the consent line shows");
    await p.click(".mb-hbform button[type=submit]");
    await p.waitForSelector("dialog.bm-hc[open] [data-hc=agree]", { timeout: 8000 }).catch(() => {});
    ok(await p.evaluate(() => window.__hcOpened) === 2, "Save again: the real health sheet opens a second time (" + await p.evaluate(() => window.__hcOpened) + " openings)");
    await p.click("dialog.bm-hc [data-hc=agree]", { timeout: 3000 }).catch(() => {});
    await p.waitForSelector(".hb-row:has-text('Take creatine daily')", { timeout: 8000 }).catch(() => {}); await sleep(400);
    const cr = calls(m, "habit_create");
    ok(m.db.health_consents.length === 1 && m.db.habits.filter((h) => h.name === "Take creatine daily").length === 1 && await row(p, "Take creatine daily").count() === 1 && await p.evaluate(() => window.__hcOpened) === 2,
      "'I agree': one health_consents row, the habit created once and on Today, the sheet opened twice in all (" + m.db.health_consents.length + " rows)");
    ok(cr.length === 3 && cr[0].p.request_id === cr[1].p.request_id && cr[1].p.request_id === cr[2].p.request_id && JSON.stringify(cr[1]) === JSON.stringify(cr[2]),
      "the retry is the same habit_create call as the declined attempts (same payload and request id), sent once (" + cr.length + " calls)");
    noErrors(m, "consent retry");
    await m.ctx.close();
  }
  {
    // drafts belong to one account: a name typed as one account never shows for the next on this device
    const B = "bbbbbbbb-2222-3333-4444-555555555555";
    const m = await open(b, { sample: false }); const p = m.page;
    await p.click(".mb-addbtn"); await sleep(500);
    await p.click(".mb-hbown"); await sleep(400);
    await p.fill("#hb-name", "My private habit"); await sleep(300);
    ok(await p.evaluate(() => Object.keys(localStorage).some((k) => /^bm\.habits\.draft\./.test(k) && /My private habit/.test(localStorage.getItem(k)))), "the draft is kept per account (bm.habits.draft.<id>)");
    await m.signInAs(B, "b@example.com"); m.addTester(B);
    await p.goto(m.BASE + "/habits/?view=new"); await p.waitForSelector(".mb-tpl, .mb-hbform", { timeout: 15000 }); await sleep(500);
    const html = await p.evaluate(() => document.getElementById("habits").innerHTML + [...document.querySelectorAll("input")].map((i) => i.value).join("|"));
    ok(!/My private habit/.test(html), "signed in as another account on the same device: New habit doesn't show the first account's draft");
    // a draft older than 7 days is dropped
    await p.evaluate((id) => localStorage.setItem("bm.habits.draft." + id, JSON.stringify({ at: Date.now() - 8 * 864e5, form: { name: "Old draft", picked: true, kind: "binary", sched: "every", days: 127, target: 1, icon: "check" } })), B);
    await p.reload(); await p.waitForSelector(".mb-tpl, .mb-hbform", { timeout: 15000 }); await sleep(500);
    ok(!/Old draft/.test(await p.evaluate(() => document.getElementById("habits").innerHTML + [...document.querySelectorAll("input")].map((i) => i.value).join("|"))) &&
      !(await p.evaluate((id) => localStorage.getItem("bm.habits.draft." + id), B)), "a draft older than 7 days is dropped");
    await m.ctx.close();
  }

  {
    // another account signs in on this browser: drafts are always cleared; the "device disconnected" toast is about
    // reminders, so it shows only while push is on
    const B = "bbbbbbbb-2222-3333-4444-555555555555";
    const toasts = () => { window.__ts = []; document.addEventListener("DOMContentLoaded", () => { new MutationObserver(() => { const t = document.querySelector(".hb-toast");
      if (t && !t.hidden && window.__ts[window.__ts.length - 1] !== t.textContent) window.__ts.push(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); }); };
    for (const push of [false, true]) {
      const m = await open(b, { sample: false, init: toasts, pushReady: push, pushEnabled: push }); const p = m.page;
      await p.evaluate(() => localStorage.setItem("bm.habits.draft.someone-else", JSON.stringify({ at: Date.now(), form: { name: "Their habit" } })));
      await m.signInAs(B, "b@example.com"); m.addTester(B);
      await p.goto(m.BASE + "/habits/?view=new"); await p.waitForSelector(".mb-tpl, .mb-hbform", { timeout: 15000 }); await sleep(800);
      const st = await p.evaluate(() => ({ owner: localStorage.getItem("bm.habits.owner"), drafts: Object.keys(localStorage).filter((k) => /^bm\.habits\.draft\./.test(k)), ts: window.__ts }));
      const said = st.ts.some((t) => /disconnected from the previous account/.test(t));
      ok(st.owner === B && !st.drafts.length, "push " + (push ? "on" : "off") + ", another account signs in: drafts cleared and this browser now belongs to it " + JSON.stringify({ owner: st.owner === B, drafts: st.drafts }));
      ok(said === push, "push " + (push ? "on: the 'device disconnected' toast shows" : "off: no 'device disconnected' toast") + " " + JSON.stringify(st.ts));
      await m.ctx.close();
    }
  }

  {
    // H8: a subscription this browser made is dropped when another account signs in, or the session ends outside
    // Habits' own sign-out (as when another tab signs out), even after push has been switched off since.
    // The push service is a stand-in (PushManager on the page): its one subscription lives in localStorage.__fsub,
    // and every unsubscribe() is counted in localStorage.__unsubs.
    const FAKE_PUSH = () => {
      if (!window.PushManager) return;
      const make = (ep) => ({ endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: "BAx", auth: "x" } }),
        unsubscribe: () => { localStorage.removeItem("__fsub"); localStorage.setItem("__unsubs", String(+(localStorage.getItem("__unsubs") || 0) + 1)); return Promise.resolve(true); } });
      PushManager.prototype.getSubscription = function () { const ep = localStorage.getItem("__fsub"); return Promise.resolve(ep ? make(ep) : null); };
      PushManager.prototype.subscribe = function () { const ep = "https://push.example/" + Math.random().toString(36).slice(2); localStorage.setItem("__fsub", ep); return Promise.resolve(make(ep)); };
      if (window.Notification) { Object.defineProperty(Notification, "permission", { get: () => "granted" }); Notification.requestPermission = () => Promise.resolve("granted"); }
    };
    const B = "bbbbbbbb-2222-3333-4444-555555555556";
    for (const how of ["another account signs in", "the session ends elsewhere"]) {
      const m = await open(b, { sample: false, init: FAKE_PUSH, pushReady: true, pushEnabled: true }); const p = m.page;
      await m.ctx.route("**/api/habits/device", (r) => r.fulfill({ contentType: "application/json", body: "{}" }));
      const made = await p.evaluate(() => window.HabitPush.enable(window.BM_HABITS_ENV).then(() => ({ sub: localStorage.getItem("__fsub"), inst: !!localStorage.getItem("bm.habits.installation") })));
      ok(!!made.sub && made.inst, how + ": with push on, this browser subscribes " + JSON.stringify(made));
      // push is switched off for the site (the env no longer has push keys)
      await m.ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript",
        body: "window.BM_HABITS_ENV=" + JSON.stringify({ enabled: true, supabaseUrl: "https://bmreview.supabase.co", supabaseKey: "sb_publishable_review", vapidPublicKey: null, pushReady: false }) + ";" }));
      await p.reload(); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(500);
      ok((await p.evaluate(() => window.BM_HABITS_ENV.pushReady === false)) && (await p.evaluate(() => localStorage.getItem("__fsub"))) === made.sub,
        how + ": push is off now and the subscription is still there before the change");
      if (how === "another account signs in") {
        await m.signInAs(B, "b2@example.com"); m.addTester(B);
        await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(800);
      } else {
        await p.evaluate(() => window.BMAuth.client().then((c) => c.auth.signOut({ scope: "local" })));
        await p.waitForFunction(() => !localStorage.getItem("bm.habits.owner"), null, { timeout: 8000 }).catch(() => {}); await sleep(500);
      }
      const st = await p.evaluate(() => navigator.serviceWorker.getRegistration("/habits/").then((r) => r.pushManager.getSubscription())
        .then((s) => ({ sub: s ? s.endpoint : null, unsubs: +(localStorage.getItem("__unsubs") || 0), owner: localStorage.getItem("bm.habits.owner") })));
      ok(st.sub === null && st.unsubs === 1, how + " with push off: the subscription this browser made is unsubscribed " + JSON.stringify(st));
      if (how === "another account signs in") ok(st.owner === B, "and the next account starts with no subscription of the previous one's " + JSON.stringify({ owner: st.owner === B }));
      noErrors(m, "push switched off, " + how);
      await m.ctx.close();
    }
  }

  console.log("11. XP (H4): the time zone ceiling, rewards on this database, the XP copy, a level-up once");
  {
    // log_max = yesterday (just after a time zone change): ticking today says why and sends nothing
    const m = await open(b, { sample: false, logMax: L.addDays(utcDay(Date.now()), -1) }); const p = m.page;
    await tap(p, row(p, "Read").locator(".hb-check")); await sleep(800);
    const t = await p.locator(".hb-toast").textContent({ timeout: 1000 }).catch(() => "");
    ok(/You changed time zone recently\. You can check this day off in a few hours\./.test(t) && !calls(m, "habit_set_done").length, "log_max yesterday: ticking today shows the time zone line and sends no write (" + calls(m, "habit_set_done").length + ")");
    await tap(p, row(p, "Steps").locator(".hb-plus")); await sleep(800);
    ok(!calls(m, "habit_add_amount").length, "a quick add on that day sends nothing either");
    await m.ctx.close();
  }
  for (const on of [false, true]) {
    const m = await open(b, { sample: false, rewardsEnabled: on, qs: "?view=progress", wait: ".hb-counters" }); const p = m.page;
    await sleep(500);
    const t = await p.textContent("#habits"), card = await p.locator(".hb-rewards").count();
    ok(on ? card === 1 && /Logging your weight/.test(t) : card === 0 && !/Logging your weight|More ways to earn XP|body measurement/.test(t), "rewards_enabled " + on + ": the rewards card and reward lines are " + (on ? "shown" : "absent"));
    ok(/Check-ins count for XP on the day or up to 6 days later\. Undoing a check-in takes its XP back\./.test(t), "How XP works says the 7-day window (rewards_enabled " + on + ")");
    await m.ctx.close();
  }
  {
    // the level table moved someone up (Option A): the level-up shows once, then never again
    const m = await member(b, { tester: true, reduced: true, seed: seedFor(utcDay(Date.now())) });
    await m.page.addInitScript((id) => { if (!sessionStorage.getItem("__lv")) { localStorage.setItem("bm.habits.lv." + id, JSON.stringify({ lvl: 2, fill: 0.5 })); sessionStorage.setItem("__lv", "1"); } }, m.sb.uid);
    const toasts = async () => { await m.page.waitForSelector(".hb-counters", { timeout: 15000 }); await sleep(700); return m.page.locator(".hb-toast:not([hidden])").textContent({ timeout: 1000 }).catch(() => ""); };
    await m.page.goto(m.BASE + "/habits/?view=progress"); const t1 = await toasts();
    await m.page.reload(); const t2 = await toasts();
    ok(/Level up! You.re Locked In now\./.test(t1) && !/Level up/.test(t2), "a level-up from the new table shows once (" + JSON.stringify(t1) + "), not after a reload (" + JSON.stringify(t2) + ")");
    await m.ctx.close();
  }

  console.log("12. Reminders off (H5 Track A): no reminder UI, route, push subscription or reminder fields (the offline shell's service worker only)");
  {
    const today = utcDay(Date.now());
    for (const width of [390, 1280]) {
      const m = await open(b, { sample: false, width, qs: "?view=reminders", init: PM_SPY }); const p = m.page;
      ok(new URL(p.url()).search === "" && !!(await p.$(".hb-daypanel")), width + ": ?view=reminders ends on Today with the URL replaced (" + p.url() + ")");
      await p.goto(m.BASE + "/habits/?view=setup"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(300);
      ok(new URL(p.url()).search === "", width + ": ?view=setup ends on Today with the URL replaced");
      const views = [["Today", "/habits/", ".hb-daypanel"], ["Progress", "/habits/?view=progress", ".hb-counters"], ["New", "/habits/?view=new", ".mb-tpl"],
        ["Edit", "/habits/?view=edit&habit=h2", "form[data-form=habit]"], ["a pending daily habit", "/habits/?view=habit&habit=h1", "[data-act=skip]"]];
      for (const [name, url, sel] of views) {
        await p.goto(m.BASE + url); await p.waitForSelector(sel, { timeout: 15000 }); await sleep(300);
        const txt = await p.evaluate(() => document.body.innerText + " " + [...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" "));
        ok(!/remind/i.test(txt) && !(await p.locator(".hb-switch[role=switch], .hb-remind, .hb-preview").count()), width + ": no reminder text or control on " + name + (/remind/i.test(txt) ? " (found: " + txt.match(/.{0,40}remind.{0,40}/i)[0] + ")" : ""));
      }
      ok(/Skipping a day doesn.t count against you\. It isn.t a completion\./.test(await p.textContent("#habits")), width + ": the pending-day line says skipping doesn't count, nothing about reminders");
      await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("[data-act=archive]", { timeout: 15000 }); await p.click("[data-act=archive]"); await sleep(300);
      const ask = await p.textContent("#habits");
      ok(/Archive .Read.\?/.test(ask) && !/remind/i.test(ask), width + ": the archive confirm says nothing about reminders");
      // H8: the one registration is the offline shell's (/habits/sw.js, scope /habits/); the page never touched pushManager
      const pmCalls = await p.evaluate(() => window.__pm.slice());
      const subs = await p.evaluate(async () => { await navigator.serviceWorker.ready; const regs = await navigator.serviceWorker.getRegistrations(); const s = await Promise.all(regs.map((r) => r.pushManager.getSubscription()));
        return { n: regs.length, scopes: regs.map((r) => new URL(r.scope).pathname), scripts: regs.map((r) => new URL((r.active || r.waiting || r.installing).scriptURL).pathname), subs: s.filter(Boolean).length }; });
      ok(subs.subs === 0 && subs.n === 1 && subs.scopes[0] === "/habits/" && subs.scripts[0] === "/habits/sw.js" && pmCalls.length === 0,
        width + ": only the offline shell's service worker, no push subscription, and the page never called pushManager " + JSON.stringify(Object.assign(subs, { pm: pmCalls })));
      ok(!m.log.some((x) => /habit_device_status/.test(x.path)), width + ": this device's reminder status is never checked");
      // signing out (Habits' own before-sign-out step, then the site's) reads nothing from pushManager either
      await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(300);
      await p.evaluate(() => navigator.serviceWorker.ready);
      const out = await p.evaluate(() => { window.__pm.length = 0; window.__same = 1; return window.BMAuth.signOut().then((r) => new Promise((res) => setTimeout(() => res(r), 800))); });
      const pmOut = await p.evaluate(() => window.__same === 1 ? window.__pm.slice() : ["(the page was replaced)"]);
      ok(out && out.ok === true && pmOut.length === 0 && !m.log.some((x) => /habit_device_forget/.test(x.path)),
        width + ": sign-out with push off makes no pushManager call and tells the server nothing about a device " + JSON.stringify({ out, pm: pmOut }));
      noErrors(m, "push off at " + width);
      await m.ctx.close();
    }
    // creating and editing a habit send no reminder fields
    const m = await open(b, { sample: false }); const p = m.page;
    await p.click(".mb-addbtn"); await sleep(500);
    await p.locator(".mb-tpl", { hasText: "screen time" }).click(); await sleep(400);
    await p.click(".mb-hbform button[type=submit]"); await p.waitForSelector(".hb-row:has-text('screen time')", { timeout: 8000 }).catch(() => {}); await sleep(300);
    await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("form[data-form=habit]", { timeout: 15000 }); await sleep(300);
    await p.fill("#hb-name", "Read more"); await p.click("form[data-form=habit] button[type=submit]"); await sleep(1200);
    const cr = calls(m, "habit_create"), up = calls(m, "habit_update");
    ok(cr.length === 1 && !Object.keys(cr[0].p).some((k) => /^reminder/.test(k)), "habit_create sends no reminder_* fields " + JSON.stringify(Object.keys((cr[0] || {}).p || {})));
    ok(up.length === 1 && !Object.keys(up[0].p).some((k) => /^reminder/.test(k)) && m.db.habits.find((h) => h.id === "h2").name === "Read more", "habit_update sends no reminder_* fields " + JSON.stringify(Object.keys((up[0] || {}).p || {})));
    noErrors(m, "push off: create and edit");
    await m.ctx.close();
  }

  console.log("13. History (H3): the 400-day window, the database's counts before it, navigation, throttle, memoization");
  {
    // n daily habits (Move, Fuel, Focus, then custom ones) started `startAgo` days before today, each done on the last
    // `days` days (today included)
    const histSeed = (today, n, startAgo, days, more) => () => {
      const s = SEEDS.notToday(), st = L.addDays(today, -startAgo), TPL = [["steps", "Steps", "steps"], ["creatine", "Take creatine", "jar"], ["journal", "Journal", "pen"]];
      s.habits = Array.from({ length: n }, (_, i) => ({ id: "hh" + i, user_id: "U", name: TPL[i] ? TPL[i][1] : "Habit " + (i + 1), template: TPL[i] ? TPL[i][0] : null, icon: TPL[i] ? TPL[i][2] : "check", color: "lavender",
        kind: "binary", unit: null, quick_add: null, cadence: "daily", start_date: st, archived_at: null, archived_on: null, reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: i, version: 1 }));
      s.habit_revisions = s.habits.map((h) => ({ habit_id: h.id, user_id: "U", effective_from: st, target: 1, days: 127 }));
      s.habit_entries = [];
      for (let k = 0; k < days; k++) s.habits.forEach((h) => s.habit_entries.push({ habit_id: h.id, user_id: "U", local_date: L.addDays(today, -k), value: 1, skipped: false, version: 1 }));
      (more || []).forEach((e) => s.habit_entries.push(Object.assign({ user_id: "U", skipped: false, version: 1 }, e)));
      s.habit_week_pauses = [];
      return s;
    };
    const today = utcDay(Date.now());
    const entriesReqs = (m) => m.log.filter((x) => x.path === "/rest/v1/habit_entries").length;
    // one load of habit_entries: its first page (the pager's later pages carry a keyset cursor, or=(...))
    const entriesLoads = (m) => m.log.filter((x) => x.path === "/rest/v1/habit_entries" && !/[?&]or=/.test(x.q)).length;
    const toProgress = async (p) => { await p.click(".mb-hbseg a[data-nav=progress]"); await p.waitForSelector(".hb-counters", { timeout: 10000 }); await sleep(300); };
    const checkins = async (p) => +((await p.textContent(".hb-counters")).match(/([\d,]+)\s*Check-ins/) || [0, "-1"])[1].replace(/,/g, "");
    const badge = async (p, name) => p.locator(".hb-badge", { hasText: name }).evaluate((e) => e.classList.contains("on")).catch(() => null);

    // (a) 5 habits x 300 days = 1,500 check-ins, behind the stand-in's 1,000-row cap
    {
      const m = await open(b, { sample: false, seed: histSeed(today, 5, 299, 300) }); const p = m.page;
      await toProgress(p);
      ok(await checkins(p) === 1500 && await badge(p, "Century") === true, "1,500 check-ins behind max-rows 1,000: Progress says " + await checkins(p) + " and Century is unlocked");
      const want = 28, grids = [];   // the open quest's grid: the last 28 days, today included
      for (let i = 0; i < 5; i++) { await p.locator(".hb-quest[data-quest]").nth(i).click(); await sleep(150); grids.push(await p.locator("#hb-quest .hb-grid .hb-cell.done").count()); }
      ok(grids.every((g) => g === want), "every habit's 28-day grid has a done cell for each day so far (" + want + "): " + grids.join(", "));
      ok(m.log.filter((x) => x.path === "/rest/v1/habit_entries").length >= 2, "habit_entries came in pages (" + entriesReqs(m) + " requests)");
      noErrors(m, "1,500 check-ins");
      await m.ctx.close();
    }
    // (b) a fresh account: create a habit, tick it, open Progress with no reload and no refetch
    {
      const m = await open(b, { sample: false, wait: ".mb-addbtn", seed: histSeed(today, 0, 0, 0) }); const p = m.page;
      await p.click(".mb-addbtn"); await sleep(500);
      await p.locator(".mb-tpl", { hasText: "screen time" }).click(); await sleep(400);
      await p.click(".mb-hbform button[type=submit]"); await p.waitForSelector(".hb-row:has-text('screen time')", { timeout: 8000 }).catch(() => {}); await settle(m, 400);
      const mark = m.log.length;
      await tapIn(p, row(p, "screen time").locator(".hb-check")); await settle(m, 500);
      await toProgress(p);
      const c1 = await checkins(p), b1 = await badge(p, "First step");
      await p.click(".mb-hbseg a[data-nav=today]"); await p.waitForSelector(".hb-daypanel"); await sleep(300);
      await tapIn(p, row(p, "screen time").locator(".hb-check")); await settle(m, 500);
      await toProgress(p);
      const c0 = await checkins(p), b0 = await badge(p, "First step");
      const after = m.log.slice(mark).filter((x) => /\/rest\/v1\/(habit_entries|rpc\/habit_lifetime_stats)$/.test(x.path));
      ok(c1 === 1 && b1 === true && c0 === 0 && b0 === false, "a fresh account's tick shows in Progress at once (Check-ins " + c1 + ", First step " + b1 + "), and its Undo (" + c0 + ", " + b0 + ")");
      ok(!after.length, "no habit_entries or habit_lifetime_stats request after the tick (" + after.map((x) => x.path).join(", ") + ")");
      noErrors(m, "fresh account tick");
      await m.ctx.close();
    }
    // (c) one habit done every day for 501 days: the database's part before the window plus the page's part add up
    {
      const m = await open(b, { sample: false, seed: histSeed(today, 1, 500, 501) }); const p = m.page;
      await toProgress(p);
      const st = await p.evaluate(() => { const S = window.__habits.state(); return { from: S.histFrom, life: S.life, oldest: S.entries.reduce((a, e) => (e.local_date < a ? e.local_date : a), "9999") }; });
      ok(await checkins(p) === 501, "501 check-ins across the window's Monday (" + st.from + "): Progress says " + await checkins(p) + " (database " + (st.life && st.life.checks) + " + window)");
      ok(st.from === L.weekStart(L.addDays(today, -400)) && st.oldest >= st.from && L.isoDow(st.from) === 1, "check-ins are loaded only from the Monday on or before today - 400 (" + st.from + ", oldest loaded " + st.oldest + ")");
      noErrors(m, "501 check-ins");
      await m.ctx.close();
    }
    // (d) coming back to the page reloads only after 60 s
    {
      const m = await open(b, { sample: false, clockAt: Date.now(), seed: histSeed(today, 3, 20, 20) }); const p = m.page;
      const vis = () => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      const n0 = entriesLoads(m);
      await vis(); await sleep(800);
      const n1 = entriesLoads(m);
      await m.advance(61000); await vis(); await sleep(800); await m.advance(5000); await vis(); await sleep(800);
      const n2 = entriesLoads(m);
      await m.advance(61000); await vis(); await sleep(800);
      const n3 = entriesLoads(m);
      ok(n1 === n0, "back on the page within 60 s of loading: no reload (" + n0 + " -> " + n1 + " loads of habit_entries)");
      ok(n2 === n1 + 1, "61 s later, twice within 10 s: one reload (" + n1 + " -> " + n2 + ")");
      ok(n3 === n2 + 1, "another 61 s later: it reloads again (" + n2 + " -> " + n3 + ")");
      noErrors(m, "visibility throttle");
      await m.ctx.close();
    }
    // (e) a ?date= older than the window: the oldest day that can still be changed
    {
      const far = L.addDays(today, -420), edge = L.addDays(today, -400);
      const m = await open(b, { sample: false, qs: "?date=" + far, seed: histSeed(today, 2, 450, 0, [{ habit_id: "hh0", local_date: edge, value: 1 }]) }); const p = m.page;
      const url = new URL(p.url()), t = await p.textContent("#habits");
      ok(url.searchParams.get("date") === edge, "?date=" + far + " is replaced with " + edge + " (" + p.url() + ")");
      // (on a phone the week controls are in the date line: Earlier week is there but can't be used at the edge)
      ok(await p.locator('.hb-wk[aria-label="Earlier week"]').isDisabled() && !(await p.locator(".hb-weeknav .hb-wprev").count()) && /Older days are in Progress\./.test(t), "no Earlier there (Earlier week is disabled), and 'Older days are in Progress.'");
      const strip = await p.$$eval(".hb-week .hb-day", (e) => e.map((x) => [x.dataset.d, x.disabled]));
      ok(strip.every(([d, off]) => off === (d < edge)) && strip.some(([d]) => d === edge), "in the week strip, only the days before " + edge + " can't be opened: " + JSON.stringify(strip));
      ok(await p.locator(`.hb-row:has-text("Steps") .hb-check[data-d="${edge}"]`).getAttribute("aria-pressed") === "true", "the check-in seeded on " + edge + " shows as done");
      const next = L.addDays(L.weekStart(edge), 7);   // the week after the oldest one: Earlier goes back to that week
      await p.goto(m.BASE + "/habits/?date=" + next); await p.waitForSelector(".hb-daypanel"); await sleep(400);
      const back = await p.locator('.hb-wk[aria-label="Earlier week"]:not([disabled])').getAttribute("data-d");
      ok(back === L.weekStart(edge) && !/Older days are in Progress\./.test(await p.textContent("#habits")), "a week later, Earlier goes to the oldest week (" + back + ") and the 'older days' line is gone");
      await p.locator('.hb-wk[aria-label="Earlier week"]').click(); await sleep(400);
      ok(new URL(p.url()).searchParams.get("date") >= edge, "Earlier lands on a day that can still be changed (" + p.url() + ")");
      noErrors(m, "date clamp");
      await m.ctx.close();
    }
    // (f) memoization: 30 habits, 600 days old, 400 days of check-ins
    {
      const m = await open(b, { sample: false, seed: histSeed(today, 30, 599, 400) }); const p = m.page;
      m.setLatency("habit_set_done", 400);
      await tapIn(p, p.locator(".hb-check").first()); await settle(m, 1200);
      const r = await p.evaluate(() => {
        const H = window.__habits, out = {};
        H.stats = { dayStatus: 0, revisionAt: 0 }; H.player(); out.first = H.stats.dayStatus;
        H.stats = { dayStatus: 0, revisionAt: 0 }; H.player(); out.again = H.stats.dayStatus;
        H.stats = { dayStatus: 0 }; H.render(); out.today = H.stats.dayStatus;
        H.stats = null; return out;
      });
      ok(r.first > 0 && r.first <= 30 * 407, "after a check-off, Progress's counts walk only the window: " + r.first + " day checks (at most " + 30 * 407 + ")");
      ok(r.again === 0, "the same counts again with no change: 0 day checks (" + r.again + ")");
      ok(r.today <= 30 * 3, "a redraw of Today checks only today's rows (" + r.today + ")");
      await toProgress(p);
      const pr = await p.evaluate(() => { const H = window.__habits; H.stats = { dayStatus: 0 }; H.render(); const n = H.stats.dayStatus; H.stats = null; return n; });
      ok(pr <= 28 * 3, "a redraw of Progress with no change re-walks nothing but the open habit's grids (" + pr + " day checks)");
      noErrors(m, "memoization");
      await m.ctx.close();
    }
    // (g) egress (H11): a cold open with 5 habits x 400 days, and a second open within 60 s
    {
      const m = await open(b, { sample: false, seed: histSeed(today, 5, 399, 400) }); const p = m.page;
      await sleep(800);
      const cold = m.bytes.total, n0 = entriesReqs(m);
      await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(800);
      console.log("       (cold open: " + cold + " bytes of JSON, " + (cold / 1024).toFixed(1) + " KB; habit_entries " + (m.bytes.byPath["/rest/v1/habit_entries"] || 0) + " bytes)");
      ok(cold <= 260 * 1024, "a cold open reads " + (cold / 1024).toFixed(1) + " KB of uncompressed JSON (budget 260 KB)");
      ok(entriesReqs(m) === n0, "opening the page again within 60 s reads no habit_entries (" + n0 + " -> " + entriesReqs(m) + ")");
      noErrors(m, "egress");
      await m.ctx.close();
    }
  }

  console.log("14. Ticking off, re-grade (H2): focus after Undo, leaving mid-save, a failed quick add, copy, the server's day");
  {
    const focused = (p) => p.evaluate(() => { const a = document.activeElement; return a ? (a.className || a.tagName) + "|" + (a.dataset.act || "") + "|" + (a.dataset.h || "") : "none"; });
    // (1) keyboard focus after Undo: the bar's Undo, the row's Undo, and the bar timing out while focused
    {
      const m = await open(b, { sample: false }); const p = m.page;
      await row(p, "Take creatine").locator(".hb-check").focus(); await p.keyboard.press("Enter"); await settle(m, 400);
      await p.focus(".mb-hbundo button"); await p.keyboard.press("Enter"); await settle(m, 400);
      const f1 = await focused(p);
      ok(entry(m, "h1").value === 0 && /hb-check\|done\|h1/.test(f1), "Undo in the bar by keyboard: focus goes to that habit's check (" + f1 + ")");
      await row(p, "Read").locator(".hb-check").focus(); await p.keyboard.press("Enter"); await settle(m, 400);
      await row(p, "Read").locator("[data-act=undo]").focus(); await p.keyboard.press("Enter"); await settle(m, 400);
      const f2 = await focused(p);
      ok(entry(m, "h2").value === 0 && /hb-check\|done\|h2/.test(f2), "Undo in the row by keyboard: focus goes to that habit's check (" + f2 + ")");
      await row(p, "Journal").locator(".hb-check").focus(); await p.keyboard.press("Enter"); await settle(m, 300);
      await p.focus(".mb-hbundo button"); await sleep(5600);
      const f3 = await focused(p);
      ok(!(await p.locator(".mb-hbundo").count()) && /hb-check\|done\|h4/.test(f3), "the bar times out while its Undo has focus: focus goes to the habit's check (" + f3 + ")");
      noErrors(m, "focus after Undo");
      await m.ctx.close();
    }
    // (2) leaving the page with an Undo queued behind a check that is still on its way
    {
      const m = await open(b, { sample: false }); const p = m.page;
      m.setLatency("habit_set_done", 600);
      await tap(p, row(p, "Take creatine").locator(".hb-check")); await sleep(120);
      await tap(p, p.locator(".mb-hbundo button")); await sleep(30);
      const queued = await p.evaluate(() => Object.values(window.__habits.state().q).map((x) => [x.inflight, x.want]));
      await p.goto(m.BASE + "/", { waitUntil: "commit" });
      await sleep(1800);
      const sent = calls(m, "habit_set_done").map((c) => [c.p_done, c.p_expected_version]);
      ok(entry(m, "h1").value === 0, "check, Undo, then leave before the check's answer: the database ends on the Undo (value " + entry(m, "h1").value + ", queued " + JSON.stringify(queued) + ", sent " + JSON.stringify(sent) + ")");
      ok(JSON.stringify(sent) === "[[true,0],[false,null]]", "the queued Undo went out on leaving, with no expected version " + JSON.stringify(sent));
      await m.ctx.close();
    }
    {
      // the same with quick adds: + three times, leave during the first save: all three counted
      const m = await open(b, { sample: false }); const p = m.page;
      m.setLatency("habit_add_amount", 600);
      await p.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('.hb-row[data-row^="h3|"] .hb-plus').click(); });
      await sleep(30);
      await p.goto(m.BASE + "/", { waitUntil: "commit" });
      await sleep(1800);
      ok(entry(m, "h3").value === 3000, "three quick adds, leaving during the first save: 3,000 saved (" + entry(m, "h3").value + ", deltas " + JSON.stringify(calls(m, "habit_add_amount").map((c) => c.p_delta)) + ")");
      await m.ctx.close();
    }
    {
      // a check tapped while a skip for the same habit and day is still saving waits behind it; leaving sends it too
      const m = await open(b, { sample: false, qs: "?view=habit&habit=h1", wait: "[data-act=skip]" }); const p = m.page;
      m.setLatency("habit_set_skip", 800);
      await p.click("[data-act=skip]"); await sleep(100);
      await p.locator('.hb-check[data-h="h1"]').click({ force: true }); await sleep(50);
      const queued = await p.evaluate(() => Object.values(window.__habits.state().q).map((x) => [x.inflight, x.want]));
      await p.goto(m.BASE + "/", { waitUntil: "commit" });
      await sleep(2000);
      const sent = calls(m, "habit_set_done").map((c) => [c.p_done, c.p_expected_version]);
      ok(entry(m, "h1").value === 1 && !entry(m, "h1").skipped, "skip still saving, check, then leave: the database ends done (" + JSON.stringify(entry(m, "h1")) + ", queued " + JSON.stringify(queued) + ")");
      ok(JSON.stringify(sent) === "[[true,null]]", "the check queued behind the skip went out on leaving, with no expected version " + JSON.stringify(sent));
      await m.ctx.close();
    }
    // (3) a failed quick add keeps the taps queued behind it
    {
      const m = await open(b, { sample: false }); const p = m.page;
      m.setRpcFail("habit_add_amount", 1, 503);
      await p.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('.hb-row[data-row^="h3|"] .hb-plus').click(); });
      await settle(m, 600);
      const err = await row(p, "Steps").locator(".hb-err").textContent().catch(() => "");
      await row(p, "Steps").locator("[data-act=retry]").click(); await settle(m, 800);
      const adds = calls(m, "habit_add_amount");
      ok(/Not saved/.test(err) && entry(m, "h3").value === 3000, "three quick adds, the first fails: Retry saves all 3,000 (" + entry(m, "h3").value + ", deltas " + JSON.stringify(adds.map((c) => c.p_delta)) + ")");
      ok(adds.length === 3 && adds[1].p_request === adds[0].p_request && adds[1].p_delta === 1000 && adds[2].p_delta === 2000 && adds[2].p_request !== adds[0].p_request,
        "Retry first resends the failed batch with its request id, then the two held taps as one batch");
      ok(/3,000 \/ 8,000/.test(await row(p, "Steps").textContent()), "the row reads 3,000 / 8,000");
      noErrors(m, "failed quick add");
      await m.ctx.close();
    }
    // (5) copy: a real conflict names the habit; the XP toast splits several rewards
    {
      const m = await open(b, { sample: false, entries: [{ habit_id: "h2", local_date: utcDay(Date.now()), value: 0, version: 1 }] }); const p = m.page;
      entry(m, "h2").version += 2;
      await tap(p, row(p, "Read").locator(".hb-check")); await settle(m, 600);
      const t = await p.locator(".hb-toast").textContent().catch(() => "");
      ok(t.indexOf("\u201CRead\u201D was changed on another device. This shows that change.") === 0, "a real conflict says which habit and what the screen shows: " + JSON.stringify(t));
      const x = await p.evaluate(() => {
        const st = (total, w, weekEarned) => ({ total, week: { start: "2026-12-14", earned: !!weekEarned, bonus: 45 }, rewards: { weight: w ? { earned: true, xp: 10, date: "2026-12-19" } : { earned: false, xp: 0, date: "2026-12-19" }, measure: { earned: false, xp: 0 } } });
        const f = window.__habits.xpGainText;
        const linked = st(1035, true); linked.rewards.weight.xp = 0;     // the weigh-in counted through its linked habit
        return [f(st(1000), st(1070)), f(st(1000), st(1045, true)), f(st(1000), st(1010, true)), f(st(1000), st(1080, false, true)), f(st(1000), linked)];
      });
      ok(JSON.stringify(x) === JSON.stringify(["+70 XP", "+35 XP, +10 XP · Weight logged", "+10 XP · Weight logged", "+35 XP, Weekly goal complete! +45 XP", "+35 XP · Weight logged"]), "XP toasts: two habits, a habit and a weigh-in, a weigh-in alone, a habit and the weekly bonus, a weigh-in through its linked habit: " + JSON.stringify(x));
      noErrors(m, "conflict and XP copy");
      await m.ctx.close();
    }
    // (5) the new-day line on Progress, and the server's day around midnight
    {
      const mid = new Date(); mid.setUTCHours(0, 0, 0, 0);
      const m = await open(b, { sample: false, clockAt: mid.getTime() - 20000, qs: "?view=progress", wait: ".hb-counters" }); const p = m.page;
      await p.evaluate(() => { window.__toasts = []; setInterval(() => { const t = document.querySelector(".hb-toast"); if (t && !t.hidden && window.__toasts[window.__toasts.length - 1] !== t.textContent) window.__toasts.push(t.textContent); }, 25); });
      await m.advance(40000); await sleep(1500);
      const ts = await p.evaluate(() => window.__toasts);
      ok(ts.includes("It\u2019s a new day.") && !ts.some((x) => /today\u2019s list/.test(x)), "on Progress at midnight: 'It’s a new day.', without pointing at a list (" + JSON.stringify(ts) + ")");
      await m.ctx.close();
    }
    {
      // this device's clock is 60 s ahead of the server's: at 00:00:10 on the device the server still says 23:59:10
      const mid = new Date(); mid.setUTCHours(0, 0, 0, 0);
      const oldDay = utcDay(mid.getTime() - 1000);
      const m = await open(b, { sample: false, clockAt: mid.getTime() - 60000, today: oldDay }); const p = m.page;
      await p.clock.runFor(70000); m.setNow(mid.getTime() - 50000); await sleep(1200);
      const heading = await p.textContent(".mb-hbdate .mb-dlong");
      await tapIn(p, row(p, "Take creatine").locator(".hb-check")); await settle(m, 800);
      const e = m.db.habit_entries.find((x) => x.habit_id === "h1" && x.local_date === oldDay);
      ok(heading === L.longDate(oldDay), "the device passed midnight before the server: Today stays on the server's day (" + heading + ")");
      ok(e && e.value === 1 && !(await p.locator(".hb-err").count()), "and a tap saves to the server's day " + oldDay + " with no error (" + JSON.stringify(calls(m, "habit_set_done").map((c) => c.p_date)) + ")");
      m.setNow(mid.getTime() + 5000); await m.advance(95000); await sleep(1500);   // (asked again after a minute)
      ok(await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(utcDay(mid.getTime())), "once the server's day changes too, Today moves on (" + await p.textContent(".mb-hbdate .mb-dlong") + ")");
      noErrors(m, "clock ahead of the server");
      await m.ctx.close();
    }
    // (5) XP answers that arrive out of order: the newest request wins, then one catch-up read
    {
      const m = await open(b); const p = m.page;
      m.setLatency("habit_set_done", (a) => (a.p_habit === "h1" ? { before: 700, after: 0 } : 100));
      await tap(p, row(p, "Take creatine").locator(".hb-check")); await sleep(50);
      const n0 = calls(m, "habit_xp_state").length;
      await tap(p, row(p, "Read").locator(".hb-check"));
      await settle(m, 1800); await sleep(500);
      const xs = (await seen(p)).xp;
      ok(xs[xs.length - 1] === 70 && calls(m, "habit_xp_state").length > n0, "the older check-off's answer (applied last) is dropped, then XP is read once more: ends at 70 (" + [...new Set(xs)].join(" -> ") + ")");
      noErrors(m, "XP out of order");
      await m.ctx.close();
    }
  }

  console.log("15. New controls (H1, A10): delete, undo archive, start again, the time zone row and card");
  {
    // Edit -> Delete habit -> confirm: gone from Today and Progress, 'Deleted.', and no rows left for it
    const m = await open(b, { sample: false, entries: [{ habit_id: "h2", local_date: utcDay(Date.now()), value: 1, version: 1 }] }); const p = m.page;
    await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("[data-act=delete]", { timeout: 15000 });
    const del = await p.locator("[data-act=delete]").boundingBox();
    await p.click("[data-act=delete]"); await sleep(300);
    const ask = (await p.textContent(".hb-delask")).replace(/\s+/g, " ").trim();
    ok(ask.startsWith("Delete “Read” and all of its history? Its check-ins and the XP they earned are removed. This can’t be undone.") && /Delete for good/.test(ask) && /Cancel/.test(ask) && del.height >= 48, "Edit: 'Delete habit' (" + Math.round(del.height) + " px) opens the confirm with the exact copy");
    await p.click("[data-act=delete-yes]"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(600);
    const toast = await p.locator(".hb-toast").textContent({ timeout: 1000 }).catch(() => "");
    ok(/Deleted\./.test(toast) && !(await row(p, "Read").count()) && calls(m, "habit_delete").length === 1, "deleted: 'Deleted.' and the habit is gone from Today (" + JSON.stringify(toast) + ")");
    ok(!m.db.habits.some((h) => h.id === "h2") && !m.db.habit_entries.some((e) => e.habit_id === "h2") && !m.db.habit_revisions.some((r) => r.habit_id === "h2"), "the stand-in has no habit, check-in or schedule rows for it");
    await p.click(".mb-hbseg a[data-nav=progress]"); await p.waitForSelector(".hb-counters"); await sleep(300);
    ok(!/\bRead\b/.test(await p.textContent(".hb-quests")), "and it is gone from Progress");
    noErrors(m, "delete from Edit");
    await m.ctx.close();
  }
  {
    // Archive (confirm copy) -> 'Archived. Undo' -> Undo: back on Today; the archived page offers Undo archive today
    const m = await open(b, { sample: false }); const p = m.page;
    await p.goto(m.BASE + "/habits/?view=edit&habit=h4"); await p.waitForSelector("[data-act=archive]", { timeout: 15000 });
    await p.click("[data-act=archive]"); await sleep(300);
    ok(/Archive “Journal”\? It stops from tomorrow\. You can undo this today\. After that, you can start it again as a new habit\./.test(await p.textContent("#habits")), "the archive confirm says exactly what can be undone and when");
    await p.click("[data-act=archive-yes]"); await p.waitForSelector(".hb-counters", { timeout: 15000 }); await sleep(400);
    const t = (await p.locator(".hb-toast").innerText({ timeout: 1000 }).catch(() => "")).replace(/\s+/g, " ").trim();
    const ub = await p.locator(".hb-toast button").boundingBox();
    ok(t === "Archived. Undo" && ub && ub.height >= 48 && m.db.habits.find((h) => h.id === "h4").archived_on === L.addDays(m.today, 1), "toast 'Archived. Undo' (button " + (ub && Math.round(ub.height)) + " px)");
    await p.click(".hb-toast button"); await sleep(1200);
    const back = m.db.habits.find((h) => h.id === "h4");
    await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel"); await sleep(300);
    ok(back.archived_at === null && calls(m, "habit_unarchive").length === 1 && await row(p, "Journal").count() === 1, "Undo: habit_unarchive, and Journal is back on Today");
    // archive again and open its page: Undo archive (no Start again) while archived_on is tomorrow
    await p.goto(m.BASE + "/habits/?view=edit&habit=h4"); await p.waitForSelector("[data-act=archive]"); await p.click("[data-act=archive]"); await sleep(200); await p.click("[data-act=archive-yes]"); await sleep(1200);
    await p.goto(m.BASE + "/habits/?view=habit&habit=h4"); await p.waitForSelector(".hb-archcard", { timeout: 15000 }); await sleep(300);
    ok(await p.locator("[data-act=unarchive]").count() === 1 && !(await p.locator("[data-act=restart]").count()) && await p.locator("[data-act=delete]").count() === 1, "the archived page on the same day: Undo archive and Delete habit, no Start again");
    await p.click("[data-act=unarchive]"); await sleep(1200);
    ok(m.db.habits.find((h) => h.id === "h4").archived_at === null, "Undo archive from the habit's page restores it");
    noErrors(m, "archive and undo");
    await m.ctx.close();
  }
  {
    // Undo archive tapped twice while the first is saving (600 ms): one habit_unarchive and one 'Archive undone.', from
    // the archived page's button and from the toast's Undo
    const count = () => { window.__undone = 0; new MutationObserver((rs) => rs.forEach((r) => { if (r.target.classList && r.target.classList.contains("hb-toast"))
      r.addedNodes.forEach((n) => { if (/^Archive undone\./.test(n.textContent || "")) window.__undone++; }); })).observe(document.body, { subtree: true, childList: true }); };
    const archive = async (m, p) => { await p.goto(m.BASE + "/habits/?view=edit&habit=h4"); await p.waitForSelector("[data-act=archive]", { timeout: 15000 }); await p.click("[data-act=archive]"); await sleep(200); await p.click("[data-act=archive-yes]"); await sleep(1200); };
    const m = await open(b, { sample: false }); const p = m.page;
    await archive(m, p);
    await p.goto(m.BASE + "/habits/?view=habit&habit=h4"); await p.waitForSelector(".hb-archcard [data-act=unarchive]", { timeout: 15000 }); await sleep(300);
    await p.evaluate(count);
    m.setLatency("habit_unarchive", 600);
    const bx = await p.locator("[data-act=unarchive]").boundingBox();
    await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); await sleep(60);
    const busy = await p.locator("[data-act=unarchive]").evaluate((e) => e.classList.contains("hb-busy")).catch(() => null);
    await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await sleep(2000);
    ok(calls(m, "habit_unarchive").length === 1 && await p.evaluate(() => window.__undone) === 1 && busy === true && m.db.habits.find((h) => h.id === "h4").archived_at === null,
      "the archived page's Undo archive tapped twice: busy while saving, one habit_unarchive, one 'Archive undone.' (" + calls(m, "habit_unarchive").length + " calls, " + await p.evaluate(() => window.__undone) + " toasts)");
    // the toast's Undo, tapped twice before the page redraws
    await archive(m, p);
    await p.evaluate(count);
    const n0 = calls(m, "habit_unarchive").length;
    await p.evaluate(() => { const x = document.querySelector(".hb-toast button"); x.click(); x.click(); });
    await sleep(2000);
    ok(calls(m, "habit_unarchive").length - n0 === 1 && await p.evaluate(() => window.__undone) === 1, "the toast's Undo tapped twice: one habit_unarchive, one 'Archive undone.' (" + (calls(m, "habit_unarchive").length - n0) + " calls, " + await p.evaluate(() => window.__undone) + " toasts)");
    noErrors(m, "Undo archive twice");
    await m.ctx.close();
  }
  {
    // an older archive (archived_on yesterday): Start again (no Undo) makes a new active habit with the same settings;
    // the archived one stays as history; Delete works from the archived page too
    const today = utcDay(Date.now());
    const extra = (s) => { const st = L.addDays(today, -40); s.habits.push({ id: "h9", user_id: "U", name: "Stretch", template: "stretch", icon: "stretch", color: "lavender", kind: "amount", unit: "min", quick_add: 5, cadence: "daily", start_date: st,
      archived_at: "2026-11-01T10:00:00Z", archived_on: L.addDays(today, -1), reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: 9, version: 2 });
      s.habit_revisions.push({ habit_id: "h9", user_id: "U", effective_from: st, target: 15, days: 31 }); return s; };
    const m = await member(b, { tester: true, reduced: true, consent: false, seed: () => extra(seedFor(today)()) });
    await m.page.addInitScript(HC_SPY);
    const p = m.page;
    await p.goto(m.BASE + "/habits/?view=habit&habit=h9"); await p.waitForSelector(".hb-archcard", { timeout: 15000 }); await sleep(300);
    ok(await p.locator("[data-act=restart]").count() === 1 && !(await p.locator("[data-act=unarchive]").count()), "archived yesterday: Start again, no Undo archive");
    // the real health sheet: 'Not now' first (nothing written, still on the archived page), then Start again + 'I agree'
    await p.click("[data-act=restart]");
    await p.waitForSelector("dialog.bm-hc[open] [data-hc=later]", { timeout: 8000 }).catch(() => {});
    ok(await p.evaluate(() => window.__hcOpened) === 1, "Start again without consent: the real health sheet (dialog.bm-hc) opens once (" + await p.evaluate(() => window.__hcOpened) + " openings)");
    await p.click("dialog.bm-hc [data-hc=later]", { timeout: 3000 }).catch(() => {}); await sleep(1200);
    ok(await p.evaluate(() => window.__hcOpened) === 1 && !m.db.health_consents.length && !m.db.habits.some((h) => h.name === "Stretch" && !h.archived_at) && calls(m, "habit_create").length === 1 &&
      await p.locator(".hb-archcard [data-act=restart]").count() === 1, "'Not now': nothing written (no health_consents row, no new habit), still on the archived habit with Start again");
    await p.click("[data-act=restart]");
    await p.waitForSelector("dialog.bm-hc[open] [data-hc=agree]", { timeout: 8000 }).catch(() => {});
    ok(await p.evaluate(() => window.__hcOpened) === 2, "Start again a second time: the real health sheet opens again (" + await p.evaluate(() => window.__hcOpened) + " openings)");
    await p.click("dialog.bm-hc [data-hc=agree]", { timeout: 3000 }).catch(() => {});
    await p.waitForSelector(".hb-habitpanel", { timeout: 15000 }).catch(() => {}); await sleep(1500);
    const made = m.db.habits.filter((h) => h.name === "Stretch" && !h.archived_at), cr = calls(m, "habit_create");
    ok(made.length === 1 && made[0].start_date === today && made[0].kind === "amount" && made[0].unit === "min" && made[0].quick_add === 5 && m.db.habit_revisions.some((r) => r.habit_id === made[0].id && r.target === 15 && r.days === 31),
      "Start again: a new active 'Stretch' from today with the same kind, unit, quick add, target and days");
    ok(cr.length === 3 && JSON.stringify(cr[0]) === JSON.stringify(cr[1]) && JSON.stringify(cr[1]) === JSON.stringify(cr[2]) && await p.evaluate(() => window.__hcOpened) === 2 && m.db.health_consents.length === 1 && !Object.keys(cr[2].p).some((k) => /^reminder/.test(k)),
      "without consent: the real sheet opened twice, and after 'I agree' the same habit_create as the declined attempt (same request id) was sent once more (no reminder fields) (" + cr.length + " calls, " + m.db.health_consents.length + " rows)");
    ok(!!m.db.habits.find((h) => h.id === "h9" && h.archived_at), "the archived habit stays as history");
    await p.goto(m.BASE + "/habits/?view=habit&habit=h9"); await p.waitForSelector("[data-act=delete]", { timeout: 15000 });
    await p.click("[data-act=delete]"); await sleep(200); await p.click("[data-act=delete-yes]"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(500);
    ok(!m.db.habits.some((h) => h.id === "h9") && /Deleted\./.test(await p.locator(".hb-toast").textContent({ timeout: 1000 }).catch(() => "")), "Delete from the archived habit's page");
    noErrors(m, "start again and delete archived");
    await m.ctx.close();
  }
  {
    // the time zone card: account New York, phone Los Angeles. Switch saves Los Angeles; Keep hides it for good
    const mk = (o) => open(b, Object.assign({ sample: false, tz: "America/New_York", timezoneId: "America/Los_Angeles" }, o));
    let m = await mk(); let p = m.page;
    const card = (await p.textContent(".hb-tzcard").catch(() => "")).replace(/\s+/g, " ");
    ok(/Your phone is on Los Angeles time\. Your habits use New York time\./.test(card) && /Switch to Los Angeles/.test(card) && /Keep New York/.test(card), "the card: " + card.trim());
    await p.click("[data-act=tz-switch]"); await sleep(1200);
    ok(JSON.stringify(calls(m, "habit_save_settings").map((c) => c.p_time_zone)) === '["America/Los_Angeles"]' && !(await p.locator(".hb-tzcard").count()), "Switch saves America/Los_Angeles and the card goes");
    await m.ctx.close();
    m = await mk(); p = m.page;
    await p.click("[data-act=tz-keep]"); await sleep(300);
    const gone1 = !(await p.locator(".hb-tzcard").count());
    await p.reload(); await p.waitForSelector(".hb-daypanel"); await sleep(500);
    ok(gone1 && !(await p.locator(".hb-tzcard").count()) && !calls(m, "habit_save_settings").length, "Keep hides it, saves nothing, and it stays hidden after a reload");
    await m.ctx.close();
    m = await mk({ tzLockedUntil: new Date(Date.now() + 3 * 3600e3).toISOString() }); p = m.page;
    ok(await p.locator(".hb-tzcard").count() === 1 && !(await p.locator("[data-act=tz-switch]").count()) && /You can change your time zone again in a few hours\./.test(await p.textContent(".hb-tzcard")), "while tz_locked_until is ahead, Switch is hidden");
    await m.ctx.close();
  }
  {
    // Progress -> Time zone -> Change -> Los Angeles at an instant where New York and Los Angeles are on different dates:
    // after Save the Today date and the Daily XP date are Los Angeles's, with no reload
    const day0 = new Date(); day0.setUTCHours(5, 30, 0, 0);
    const T = day0.getTime(), dIn = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(T));
    const ny = dIn("America/New_York"), la = dIn("America/Los_Angeles");
    ok(ny !== la, "(fixture: at " + new Date(T).toISOString() + " New York is " + ny + " and Los Angeles " + la + ")");
    let m = await open(b, { sample: false, tz: "America/New_York", timezoneId: "America/New_York", clockAt: T, today: ny }); let p = m.page;
    await p.goto(m.BASE + "/habits/?view=progress"); await p.waitForSelector(".hb-tzrow", { timeout: 15000 }); await sleep(300);
    ok(/New York/.test(await p.textContent(".hb-tzrow")), "Progress has a Time zone row: " + (await p.textContent(".hb-tzrow")).replace(/\s+/g, " ").trim().slice(0, 60));
    const ch = await p.locator("[data-act=tz-change]").boundingBox();
    await p.click("[data-act=tz-change]"); await sleep(200);
    await p.selectOption("#hb-tz", "America/Los_Angeles"); await p.click("[data-act=tz-save]"); await sleep(1500);
    const st = await p.evaluate(() => { const S = window.__habits.state(); return { today: S.today, xp: S.xp && S.xp.today && S.xp.today.date, tz: S.tz }; });
    await p.click(".mb-hbseg a[data-nav=today]"); await p.waitForSelector(".hb-daypanel"); await sleep(300);
    ok(ch.height >= 48 && st.tz === "America/Los_Angeles" && st.today === la && st.xp === la && await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(la),
      "after Save, without a reload: Today is " + st.today + ", the Daily XP date " + st.xp + ", the heading " + await p.textContent(".mb-hbdate .mb-dlong") + " (Change " + Math.round(ch.height) + " px)");
    noErrors(m, "time zone change");
    await m.ctx.close();
    // refused: the copy says the habits stay on New York, and the heading still uses New York
    m = await open(b, { sample: false, tz: "America/New_York", timezoneId: "America/New_York", clockAt: T, today: ny }); p = m.page;
    m.setRpcFail("habit_save_settings", 1, 400, { code: "22023", message: "invalid time zone", details: null, hint: null });
    await p.goto(m.BASE + "/habits/?view=progress"); await p.waitForSelector(".hb-tzrow", { timeout: 15000 }); await sleep(300);
    await p.click("[data-act=tz-change]"); await sleep(200); await p.selectOption("#hb-tz", "America/Los_Angeles"); await p.click("[data-act=tz-save]"); await sleep(1200);
    const t = await p.locator(".hb-toast").textContent({ timeout: 1000 }).catch(() => "");
    await p.click(".mb-hbseg a[data-nav=today]"); await p.waitForSelector(".hb-daypanel"); await sleep(300);
    ok(/That time zone isn.t supported\. Your habits stay on New York time\./.test(t) && await p.textContent(".mb-hbdate .mb-dlong") === L.longDate(ny), "a refused change: '" + t.trim() + "' and the heading still shows " + L.longDate(ny));
    await m.ctx.close();
  }

  console.log("16. The Undo bar and toasts (H2, A3c): no overlap, rows kept clear of the bar");
  {
    const nine = (today) => () => { const s = SEEDS.notToday(), st = L.addDays(today, -30);
      s.habits = Array.from({ length: 9 }, (_, i) => ({ id: "h" + i, user_id: "U", name: "Habit " + (i + 1), template: null, icon: "check", color: "lavender", kind: "binary", unit: null, quick_add: null, cadence: "daily",
        start_date: st, archived_at: null, archived_on: null, reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: i, version: 1 }));
      s.habit_revisions = s.habits.map((h) => ({ habit_id: h.id, user_id: "U", effective_from: st, target: 1, days: 127 })); s.habit_entries = []; s.habit_week_pauses = []; return s; };
    for (const width of [390, 1280]) {
      const m = await open(b, { sample: false, width, phone: width < 500, dpr: 1, seed: nine(utcDay(Date.now())) }); const p = m.page;
      // the first habit's XP answer arrives while the bar is up for the second: its toast shows with the bar
      m.setLatency("habit_set_done", (a) => (a.p_habit === "h0" ? 150 : 900));
      await p.locator('.hb-check[data-h="h0"]').click(); await sleep(20);
      await p.locator('.hb-check[data-h="h1"]').click(); await sleep(400);
      const r = await p.evaluate(() => { const g = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null; const x = e.getBoundingClientRect(); return { top: x.top, bottom: x.bottom }; };
        return { toast: g(".hb-toast"), text: (document.querySelector(".hb-toast") || {}).textContent, bar: g(".mb-hbundo"), tabs: g(".mb-tabs") }; });
      ok(r.toast && r.bar && r.toast.bottom <= r.bar.top && (!r.tabs || r.toast.bottom <= r.tabs.top), width + ": the XP toast ('" + r.text + "') sits above the Undo bar and the tab bar (" + JSON.stringify(r) + ")");
      await settle(m, 600);
      // with the bar up, a row's check focused under it scrolls clear of it
      await p.locator('.hb-check[data-h="h2"]').click(); await sleep(300);
      const f = await p.evaluate(() => {
        const bar = document.querySelector(".mb-hbundo").getBoundingClientRect(), checks = [...document.querySelectorAll(".hb-check")];
        const c = checks[checks.length - 2], q0 = c.getBoundingClientRect();
        window.scrollBy(0, (q0.top + q0.height / 2) - (bar.top + bar.height / 2));
        const under = c.getBoundingClientRect(); if (document.activeElement) document.activeElement.blur(); c.focus();
        const q = c.getBoundingClientRect(), b2 = document.querySelector(".mb-hbundo").getBoundingClientRect();
        return { under: under.bottom > b2.top, bottom: q.bottom, barTop: b2.top };
      });
      ok(f.under && f.bottom <= f.barTop, width + ": a check focused under the Undo bar scrolls clear of it (bottom " + Math.round(f.bottom) + ", bar top " + Math.round(f.barTop) + ")");
      noErrors(m, width + ": toast and bar");
      await m.ctx.close();
    }
  }

  console.log("17. Download my habit data (H10, A10): two CSV files, complete and injection-safe, and in-app browsers");
  {
    const today = utcDay(Date.now());
    const exportSeed = () => { const s = SEEDS.notToday(), st = L.addDays(today, -299);
      const H = (id, name, tpl, so) => ({ id, user_id: "U", name, template: tpl, icon: "check", color: "lavender", kind: "binary", unit: null, quick_add: null, cadence: "daily", start_date: st, archived_at: null, archived_on: null,
        reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: so, version: 1 });
      s.habits = [H("e1", "Take creatine", "creatine", 1), H("e2", "Read", "read", 2), H("e3", "Journal", "journal", 3), H("e4", "Steps", "steps", 4), H("e5", '=HYPERLINK("x")', null, 5)];
      s.habit_revisions = s.habits.map((h) => ({ habit_id: h.id, user_id: "U", effective_from: st, target: 1, days: 127 }));
      s.habit_entries = []; for (let k = 0; k < 300; k++) s.habits.forEach((h) => s.habit_entries.push({ habit_id: h.id, user_id: "U", local_date: L.addDays(today, -k), value: 1, skipped: false, version: 1 }));
      s.habit_week_pauses = []; return s; };
    const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0 (iPhone14,2; iOS 17_0; en_US)";
    {
      const m = await open(b, { sample: false, qs: "?view=progress", wait: ".hb-badgecard", seed: exportSeed }); const p = m.page;
      const btn = p.locator("[data-act=export]");
      const below = await p.evaluate(() => { const bc = document.querySelector(".hb-badgecard"), x = document.querySelector("[data-act=export]"); return !!(bc && x && (bc.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING)); });
      const box = await btn.boundingBox();
      ok(/Download my habit data \(CSV\)/i.test(await btn.textContent()) && below && box && box.height >= 48, "Progress has 'Download my habit data (CSV)' below Badges, " + (box && Math.round(box.height)) + " px tall");
      const files = {}; p.on("download", async (d) => { files[d.suggestedFilename()] = d; });
      await btn.scrollIntoViewIfNeeded(); await btn.click();
      for (let i = 0; i < 50 && Object.keys(files).length < 2; i++) await sleep(200);
      const names = Object.keys(files).sort();
      ok(JSON.stringify(names) === JSON.stringify(["habit-data-" + today + ".csv", "habits-" + today + ".csv"]), "two downloads: " + JSON.stringify(names));
      const read = async (n) => files[n] ? fs.readFileSync(await files[n].path(), "utf8") : "";
      const data = await read("habit-data-" + today + ".csv"), hab = await read("habits-" + today + ".csv");
      const lines = data.split("\r\n").filter(Boolean);
      ok(lines[0] === '"date","habit","category","kind","value","target","unit","status","skipped"', "habit-data header: " + lines[0]);
      ok(lines.length - 1 === 1500, "one row per check-in, all 1,500 behind the 1,000-row cap (" + (lines.length - 1) + ")");
      ok(hab.split("\r\n")[0] === '"habit","kind","unit","cadence","schedule","start_date","archived_on"', "habits header: " + hab.split("\r\n")[0]);
      ok(hab.includes(`"'=HYPERLINK(""x"")"`) && data.includes(`"'=HYPERLINK(""x"")"`) && !/(^|,)"=HYPERLINK/m.test(hab + data), "a habit named =HYPERLINK(\"x\") is exported as \"'=HYPERLINK(\"\"x\"\")\"");
      ok(/"XP total","1495"/.test(hab), "the habits file ends with the account's XP total, 1,390 + 3 x 35 today (" + (hab.match(/"XP total","\d+"/) || ["none"])[0] + ")");
      const entryReqs = m.log.filter((x) => x.path === "/rest/v1/habit_entries");
      ok(entryReqs.some((x) => !/local_date=gte/.test(x.q)), "the export reads habit_entries with no date window");
      noErrors(m, "export");
      await m.ctx.close();
    }
    {
      // Instagram's browser, no share sheet for files: the open-in-browser line with Copy link, and no download
      const m = await open(b, { sample: false, qs: "?view=progress", wait: ".hb-badgecard", seed: exportSeed, userAgent: IG }); const p = m.page;
      let dl = 0; p.on("download", () => { dl++; });
      await p.locator("[data-act=export]").scrollIntoViewIfNeeded(); await p.click("[data-act=export]"); await sleep(2500);
      const t = await p.textContent("#habits"), cp = await p.locator("[data-act=export-copy]").boundingBox().catch(() => null);
      ok(/Downloads don\u2019t work inside Instagram or TikTok\. Open this page in Safari or Chrome to download\./.test(t) && cp && cp.height >= 48 && dl === 0, "Instagram: the open-in-browser line, a Copy link button (" + (cp && Math.round(cp.height)) + " px) and no download (" + dl + ")");
      const line = await p.locator("[role=status]", { hasText: "Downloads don" }).evaluate((e) => ({ inline: e.getAttribute("style"), cls: e.className, mt: getComputedStyle(e).marginTop })).catch(() => null);
      ok(line && line.inline === null && /\bhb-exportline\b/.test(line.cls) && line.mt === "16px", "the open-in-browser line is styled by a class on the spacing scale, not inline (" + JSON.stringify(line) + ")");
      noErrors(m, "export in Instagram");
      await m.ctx.close();
    }
    {
      // Instagram's browser with a share sheet that takes files: both files go to it
      const init = () => { window.__shared = null; navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.__shared = d.files.map((f) => f.name + ":" + f.type + ":" + f.size); return Promise.resolve(); }; };
      const m = await open(b, { sample: false, qs: "?view=progress", wait: ".hb-badgecard", seed: exportSeed, userAgent: IG, init }); const p = m.page;
      await p.reload(); await p.waitForSelector(".hb-badgecard"); await sleep(500);
      await p.locator("[data-act=export]").scrollIntoViewIfNeeded(); await p.click("[data-act=export]"); await sleep(2500);
      const shared = await p.evaluate(() => window.__shared);
      ok(Array.isArray(shared) && shared.length === 2 && shared[0].startsWith("habit-data-" + today + ".csv:text/csv:") && !/Downloads don/.test(await p.textContent("#habits")), "Instagram with a file share sheet: both files go to it " + JSON.stringify(shared));
      noErrors(m, "export share sheet");
      await m.ctx.close();
    }
  }

  console.log("18. The Undo bar: contrast and size");
  for (const w of [360, 390, 1280]) {
    const m = await open(b, { width: w }); const p = m.page;
    await row(p, "Take creatine").locator(".hb-check").click();
    await p.waitForSelector(".mb-hbundo button", { timeout: 3000 });
    const st = await p.evaluate(() => { const u = document.querySelector(".mb-hbundo button"), cs = getComputedStyle(u); return { fg: cs.color, bg: cs.backgroundColor, h: u.getBoundingClientRect().height }; });
    const cr = contrast(st.fg, st.bg);
    ok(cr >= 4.5 && st.h >= 48, w + " px: Undo is " + st.fg + " on " + st.bg + " (" + cr.toFixed(2) + ":1), " + st.h + " px tall");
    if (w === 390) {
      await p.addScriptTag({ content: fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8") });
      const v = await p.evaluate(() => window.axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } }).then((r) => r.violations.flatMap((x) => x.nodes.map((n) => n.target.join(" ")))));
      ok(!v.length, "axe: no color-contrast issue on Today with the Undo bar visible" + (v.length ? " (" + v.join(", ") + ")" : ""));
    }
    await m.ctx.close();
  }

  console.log("19. Saving controls that can still be tapped keep full contrast");
  {
    const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
    // the effective opacity of an element: its own times every ancestor's
    const look = (loc) => loc.evaluate((e) => { let o = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) o *= +getComputedStyle(n).opacity; return { o, busy: !!e.closest(".hb-busy"), pe: getComputedStyle(e).pointerEvents, cur: getComputedStyle(e).cursor }; });
    const axeOn = (p, sel) => p.evaluate((s) => window.axe.run(document.querySelector(s), { runOnly: { type: "rule", values: ["color-contrast"] } }).then((r) => r.violations.flatMap((x) => x.nodes.map((n) => n.target.join(" ") + ": " + n.failureSummary.replace(/\s+/g, " ")))), sel);
    for (const w of [390, 1280]) {
      const m = await open(b, { width: w }); const p = m.page;
      await p.addScriptTag({ content: axeSrc });
      m.setLatency("habit_set_done", 4000); m.setLatency("habit_add_amount", 4000);
      await tapIn(p, row(p, "Take creatine").locator(".hb-check"));
      await tapIn(p, row(p, "Steps").locator(".hb-plus"));
      await p.waitForSelector('[data-row^="h1|"] .hb-ctrl.hb-busy', { timeout: 2000 });
      await p.waitForSelector('[data-row^="h3|"] .hb-ctrl.hb-busy', { timeout: 2000 });
      for (const [name, sel] of [["Take creatine", ".hb-check"], ["Steps", ".hb-plus"]]) {
        const st = await look(row(p, name).locator(sel));
        ok(st.busy && st.pe !== "none" && st.o === 1, w + " px: " + name + " while saving is still tappable at full opacity (busy " + st.busy + ", pointer-events " + st.pe + ", opacity " + st.o + ")");
        ok(st.cur === "progress", w + " px: " + name + " while saving shows the progress cursor (cursor " + st.cur + ")");
      }
      const v = await axeOn(p, '[data-row^="h3|"]'), v1 = await axeOn(p, '[data-row^="h1|"]');
      ok(!v.length && !v1.length, w + " px: axe finds no color-contrast issue on the saving rows" + (v.length || v1.length ? " (" + v.concat(v1).join(" | ") + ")" : ""));
      await settle(m, 4500);
      noErrors(m, w + " px saving contrast");
      await m.ctx.close();
    }
    {
      // a weekly goal's Log a session button, also tappable while saving
      const m = await open(b, { weekly: true, qs: "?view=habit&habit=h5", wait: "[data-act=session]" }); const p = m.page;
      await p.addScriptTag({ content: axeSrc });
      m.setLatency("habit_set_done", 4000);
      await tapIn(p, p.locator("[data-act=session]").first());
      await p.waitForSelector("[data-act=session].hb-busy", { timeout: 2000 });
      const st = await look(p.locator("[data-act=session]").first());
      ok(st.pe !== "none" && st.o === 1, "weekly Log a session while saving is tappable at full opacity (pointer-events " + st.pe + ", opacity " + st.o + ")");
      ok(st.cur === "progress", "weekly Log a session while saving shows the progress cursor (cursor " + st.cur + ")");
      const v = await p.evaluate(() => window.axe.run(document.querySelector("[data-act=session]"), { runOnly: { type: "rule", values: ["color-contrast"] } }).then((r) => r.violations.flatMap((x) => x.nodes.map((n) => n.target.join(" ")))));
      ok(!v.length, "axe: no color-contrast issue on the saving session button" + (v.length ? " (" + v.join(", ") + ")" : ""));
      await settle(m, 4500);
      noErrors(m, "weekly session saving contrast");
      await m.ctx.close();
    }
  }

  console.log("H8. Offline and back online");
  {
    // a check-off tapped offline fails on its row with Retry; back online the row says so (nothing is resent by
    // itself), and Retry saves it
    const m = await open(b, { sample: false }); const p = m.page;
    // (the stand-in answers routed requests even while the context is offline, so the write is cut off as offline too)
    const cut = (r) => r.abort("internetdisconnected");
    await m.ctx.setOffline(true); await m.ctx.route("**/rest/v1/rpc/habit_set_done", cut); await sleep(300);
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await settle(m, 800);
    const r = row(p, "Take creatine"), err1 = (await r.locator(".hb-err").textContent().catch(() => "")).trim();
    ok(/Not saved/.test(err1) && await r.locator(".hb-err [data-act=retry]").count() === 1, "offline: the row says it isn't saved, with Retry (" + JSON.stringify(err1) + ")");
    const sent0 = calls(m, "habit_set_done").length;
    await m.ctx.unroute("**/rest/v1/rpc/habit_set_done", cut); await m.ctx.setOffline(false); await sleep(1200);
    const err2 = (await r.locator(".hb-err").textContent().catch(() => "")).trim();
    ok(err2 === "Back online. Tap Retry to save. Retry" && await r.locator(".hb-err[role=alert]").count() === 1, "back online: 'Back online. Tap Retry to save.' with its Retry (" + JSON.stringify(err2) + ")");
    ok(calls(m, "habit_set_done").length === sent0 && entry(m, "h1").value === 0, "coming back online resends nothing by itself");
    await r.locator("[data-act=retry]").click();
    await settle(m, 600);
    ok(entry(m, "h1").value === 1 && await row(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "true" && !(await row(p, "Take creatine").locator(".hb-err").count()), "Retry saves it");
    noErrors(m, "offline and back online");
    await m.ctx.close();
  }

  console.log("20. The member layout's everyday controls (H12 coverage): amount, skip, weekly, edit, archive");
  const toastSaid = (p, re) => p.waitForFunction((src) => { const t = document.querySelector(".hb-toast"); return !!t && !t.hidden && new RegExp(src).test(t.textContent); }, re.source, { timeout: 5000 }).then(() => true, () => false);
  {
    // amount: one quick add, then Edit amount to an exact figure
    const m = await open(b, { sample: false }); const p = m.page;
    await tapIn(p, row(p, "Steps").locator(".hb-plus")); await settle(m, 600);
    const qa = calls(m, "habit_add_amount");
    ok(qa.length === 1 && qa[0].p_delta === 1000 && qa[0].p_date === m.today && entry(m, "h3").value === 1000 && /1,000 \/ 8,000/.test(await row(p, "Steps").textContent()),
      "quick add: one habit_add_amount of +1,000 for today, the database has 1,000 and the row reads 1,000 / 8,000 (" + JSON.stringify(qa) + ")");
    await tapIn(p, row(p, "Steps").locator("[data-act=editamt]"));
    await p.fill(".hb-amtedit input", "5500"); await p.click(".hb-amtedit button[type=submit]"); await settle(m, 600);
    const sa = calls(m, "habit_set_amount");
    ok(sa.length === 1 && sa[0].p_value === 5500 && sa[0].p_date === m.today && entry(m, "h3").value === 5500 && /5,500 \/ 8,000/.test(await row(p, "Steps").textContent()) && !(await p.locator(".hb-amtedit").count()),
      "Edit amount 5500: one habit_set_amount, the database has 5,500, the row reads 5,500 / 8,000 and the form closes (" + JSON.stringify(sa) + ")");
    noErrors(m, "amount");
    await m.ctx.close();
  }
  {
    // skip, then unskip, on a daily habit's own page
    const m = await open(b, { sample: false, qs: "?view=habit&habit=h1", wait: "[data-act=skip]" }); const p = m.page;
    await tapIn(p, p.locator("[data-act=skip]").first()); await settle(m, 600);
    let e = entry(m, "h1");
    ok(e.skipped === true && e.value === 0 && JSON.stringify(calls(m, "habit_set_skip").map((c) => [c.p_date, c.p_skip])) === JSON.stringify([[m.today, true]]) &&
      await p.locator("[data-act=unskip]").count() === 1 && /Skipped today · not counted/.test(await p.textContent("#habits")),
      "Skip today: saved skipped for today, the page says 'Skipped today · not counted' and offers Unskip (" + JSON.stringify(e) + ")");
    await tapIn(p, p.locator("[data-act=unskip]").first()); await settle(m, 600);
    e = entry(m, "h1");
    ok(e.skipped === false && calls(m, "habit_set_skip").length === 2 && calls(m, "habit_set_skip")[1].p_skip === false && await p.locator("[data-act=unskip]").count() === 0 &&
      await p.locator("[data-act=skip]").count() === 1 && !/Skipped today/.test(await p.textContent("#habits")),
      "Unskip: saved not skipped, Skip today is back and the skipped line is gone (" + JSON.stringify(e) + ")");
    noErrors(m, "skip and unskip");
    await m.ctx.close();
  }
  {
    // a weekly goal: log a session, then pause and resume the week
    const m = await open(b, { sample: false, weekly: true, qs: "?view=habit&habit=h5", wait: "[data-act=session]" }); const p = m.page;
    const ws = L.weekStart(m.today), card = () => p.locator(".hb-card", { hasText: "Weekly goal" }).first().textContent();
    await tapIn(p, p.locator("[data-act=session]").first()); await settle(m, 600);
    ok(entry(m, "h5").value === 1 && /1 of 3/.test(await card()) && /Logged today/.test(await p.locator("[data-act=session]").first().textContent()),
      "Log a session: saved for today, the card reads 1 of 3 and Logged today");
    await tapIn(p, p.locator("[data-act=weekpause]").first()); await settle(m, 600);
    const pz = calls(m, "habit_set_week_pause");
    ok(m.db.habit_week_pauses.length === 1 && m.db.habit_week_pauses[0].habit_id === "h5" && m.db.habit_week_pauses[0].week_start === ws && pz.length === 1 && pz[0].p_paused === true &&
      /Paused this week\. It won.t count either way\./.test(await card()) && /Resume this week/.test(await p.locator("[data-act=weekpause]").first().textContent()),
      "Pause this week: a pause row for the week of " + ws + ", the card says it won't count and offers Resume (" + JSON.stringify(pz) + ")");
    await tapIn(p, p.locator("[data-act=weekpause]").first()); await settle(m, 600);
    ok(!m.db.habit_week_pauses.length && calls(m, "habit_set_week_pause")[1].p_paused === false && !/Paused this week/.test(await card()) &&
      /Pause this week/.test(await p.locator("[data-act=weekpause]").first().textContent()) && /Logged today/.test(await p.locator("[data-act=session]").first().textContent()),
      "Resume this week: the pause row is gone and the session is still logged");
    noErrors(m, "weekly session and pause");
    await m.ctx.close();
  }
  {
    // Edit: a new daily target and new days start tomorrow; today keeps what it had
    const m = await open(b, { sample: false }); const p = m.page, tomorrow = L.addDays(m.today, 1);
    await p.goto(m.BASE + "/habits/?view=edit&habit=h3"); await p.waitForSelector("#hb-target", { timeout: 15000 }); await sleep(300);
    await p.fill("#hb-target", "10000"); await p.click(".hb-formfoot button[type=submit]");
    const saved = await toastSaid(p, /^Saved\.$/); await settle(m, 400);
    const up = calls(m, "habit_update"), rev = m.db.habit_revisions.filter((r) => r.habit_id === "h3");
    ok(saved && up.length === 1 && up[0].p.target === 10000 && !("days" in up[0].p) && rev.some((r) => r.effective_from === tomorrow && r.target === 10000) && rev.some((r) => r.effective_from < tomorrow && r.target === 8000),
      "Edit target to 10000: habit_update sends the target only, the database gets a revision from tomorrow and keeps 8,000 before it, 'Saved.' shows (" + JSON.stringify(rev.map((r) => [r.effective_from, r.target])) + ")");
    await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(300);
    {
      // the amount line itself (the row's text runs the '+1,000' button straight into it: "+1,0000 / 8,000")
      const amt = ((await row(p, "Steps").locator(".hb-amt > span").first().textContent()) || "").replace(/\s+/g, " ").trim();
      ok(amt === "0 / 8,000 steps", "Today still counts against today's 8,000 (" + JSON.stringify(amt) + ")");
    }
    await p.goto(m.BASE + "/habits/?view=edit&habit=h3"); await p.waitForSelector("#hb-target", { timeout: 15000 }); await sleep(300);
    ok(await p.inputValue("#hb-target") === "10000", "opening Edit again shows the new target (" + await p.inputValue("#hb-target") + ")");
    // days on a binary daily habit: Choose days (weekdays), then Monday off
    await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("form[data-form=habit]", { timeout: 15000 }); await sleep(300);
    await p.click("[data-seg=Schedule][data-v=days]"); await sleep(200);
    await p.click(".hb-days button[aria-label=Monday]"); await sleep(200);
    await p.click(".hb-formfoot button[type=submit]");
    const saved2 = await toastSaid(p, /^Saved\.$/); await settle(m, 400);
    const up2 = calls(m, "habit_update")[1] || { p: {} }, r2 = m.db.habit_revisions.find((r) => r.habit_id === "h2" && r.effective_from === tomorrow);
    ok(saved2 && up2.p.days === 30 && !("target" in up2.p) && r2 && r2.days === 30 && m.db.habit_revisions.some((r) => r.habit_id === "h2" && r.effective_from < tomorrow && r.days === 127),
      "Edit days to Tuesday-Friday: habit_update sends days 30, a revision from tomorrow has days 30, every day before it (" + JSON.stringify(up2.p) + ")");
    await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("form[data-form=habit]", { timeout: 15000 }); await sleep(300);
    ok(await p.getAttribute("[data-seg=Schedule][data-v=days]", "aria-pressed") === "true" && await p.$$eval(".hb-days button[aria-pressed=true]", (x) => x.map((e) => e.getAttribute("aria-label")).join(",")) === "Tuesday,Wednesday,Thursday,Friday",
      "opening Edit again shows Choose days with Tuesday to Friday");
    noErrors(m, "edit target and days");
    await m.ctx.close();
  }
  {
    // Archive: asks first; Cancel writes nothing; Archive stops it from tomorrow and keeps its history
    const today = utcDay(Date.now());
    const m = await open(b, { sample: false, entries: [{ habit_id: "h2", local_date: L.addDays(today, -1), value: 1 }] }); const p = m.page;
    await p.goto(m.BASE + "/habits/?view=edit&habit=h2"); await p.waitForSelector("[data-act=archive]", { timeout: 15000 }); await sleep(300);
    await p.click("[data-act=archive]"); await sleep(200);
    await p.click("[data-act=archive-no]"); await sleep(200);
    ok(!calls(m, "habit_archive").length && m.db.habits.find((h) => h.id === "h2").archived_on === null && await p.locator("[data-act=archive]").count() === 1, "Archive, then Cancel: nothing sent, the habit stays active");
    await p.click("[data-act=archive]"); await sleep(200);
    await p.click("[data-act=archive-yes]");
    // (the toast is 'Archived.' with an Undo button; section 15 checks the Undo)
    const said = await toastSaid(p, /^Archived\./); await settle(m, 400);
    const h2 = m.db.habits.find((h) => h.id === "h2");
    ok(said && calls(m, "habit_archive").length === 1 && h2.archived_on === L.addDays(today, 1) && m.db.habit_entries.some((e) => e.habit_id === "h2" && e.value === 1) && new URL(p.url()).searchParams.get("view") === "progress",
      "Archive: one habit_archive, archived from tomorrow (" + h2.archived_on + "), its check-ins kept, an 'Archived.' toast and on to Progress");
    noErrors(m, "archive");
    await m.ctx.close();
  }

  console.log("H8. The offline shell: a cold open without a connection shows the branded offline page");
  {
    // SHELL as sw.js declares it (tests/habits/branding.test.js checks it against fonts.css and offline.html)
    const swSrc = fs.readFileSync(path.join(__dirname, "..", "..", "habits/sw.js"), "utf8");
    const SHELL = (swSrc.match(/var SHELL = \[([\s\S]*?)\];/)[1].match(/"[^"]+"/g) || []).map((x) => JSON.parse(x));
    const SHOTS = process.env.H8_SHOTS || path.join(__dirname, "..", "..", "test-output", "h8-shots");
    fs.mkdirSync(SHOTS, { recursive: true });
    const looks = (p, head) => p.evaluate((head) => {
      const cs = (el) => el ? getComputedStyle(el) : null, h = document.querySelector(head), t = document.querySelector(head === "h1.hb-h1" ? ".hb-sub" : ".hb-row");
      return { html: cs(document.documentElement).backgroundColor, body: cs(document.body).backgroundColor, head: cs(h) && cs(h).fontFamily, text: cs(t) && cs(t).fontFamily };
    }, head);
    const first = (ff) => String(ff || "").split(",")[0].trim().replace(/["']/g, "");
    for (const width of [390, 1280]) {
      const m = await open(b, { sample: false, width, dpr: 2, init: PM_SPY }); const p = m.page;
      const sw = await p.evaluate(() => navigator.serviceWorker.ready.then((r) => new URL(r.active.scriptURL).pathname));
      await p.reload(); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(500);
      const ctl = await p.evaluate(() => !!navigator.serviceWorker.controller);
      ok(sw === "/habits/sw.js" && ctl, width + ": the shell's service worker is installed and controls the page after one reload (" + sw + ", controlled " + ctl + ")");
      const on = await looks(p, "h1.mb-title");
      const before = await p.evaluate(() => caches.keys());

      // offline: a cold navigation to the app (Progress here) answers with the offline page, styled from the cache
      const failed = []; const onFail = (r) => failed.push(new URL(r.url()).pathname); p.on("requestfailed", onFail);
      await m.ctx.setOffline(true);
      await p.goto(m.BASE + "/habits/?view=progress").catch(() => {});
      await p.waitForSelector("#hb-try-again", { timeout: 10000 }).catch(() => {});
      await p.evaluate(() => document.fonts.ready); await sleep(300);
      const words = await p.evaluate(() => [document.querySelector("h1") && document.querySelector("h1").textContent, document.querySelector(".hb-sub") && document.querySelector(".hb-sub").textContent].join(" "));
      ok(words === "You\u2019re offline. Habits needs a connection to load and save. Your check-ins are safe on our servers.", width + ": offline, opening Habits shows 'You’re offline. Habits needs a connection…' (" + JSON.stringify(words) + ")");
      const off = await looks(p, "h1.hb-h1");
      ok(off.html === on.html && off.body === on.body && off.html !== "rgba(0, 0, 0, 0)", width + ": the offline page's background is the app's (html " + off.html + " / " + on.html + ", body " + off.body + " / " + on.body + ")");
      ok(first(off.head) && first(off.head) === first(on.head) && first(off.text) === first(on.text), width + ": heading and body text use the app's font families (heading " + first(off.head) + " / " + first(on.head) + ", text " + first(off.text) + " / " + first(on.text) + ")");
      // (Habits sets its text in the site's pixel faces, so those are the families checked: each is loaded, from the cache)
      const fc = await p.evaluate((fams) => ({ checks: fams.map((f) => document.fonts.check('16px "' + f + '"')), loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")) }), [first(off.head), first(off.text)]);
      ok(fc.checks.every(Boolean) && fc.loaded.includes(first(off.head)) && fc.loaded.includes(first(off.text)), width + ": document.fonts.check is true offline for '" + first(off.head) + "' and '" + first(off.text) + "', loaded: " + JSON.stringify(fc.loaded));
      const cdp = await m.ctx.newCDPSession(p); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
      const doc = await cdp.send("DOM.getDocument");
      const platform = async (sel) => { const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: sel }); return nodeId ? (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts : []; };
      const ph = await platform("h1.hb-h1"), pt = await platform(".hb-sub"), pb = await platform("#hb-try-again");
      const site = (fs_) => fs_.length > 0 && fs_.every((f) => f.isCustomFont && /^(VT323|Poppins)/i.test(f.familyName));
      ok(site(ph) && site(pt) && site(pb), width + ": the platform fonts are the site's web fonts, not a system fallback (heading " + JSON.stringify(ph.map((f) => f.familyName)) + ", text " + JSON.stringify(pt.map((f) => f.familyName)) + ", button " + JSON.stringify(pb.map((f) => f.familyName)) + ")");
      ok(failed.filter((x) => x !== "/habits/").length === 0, width + ": the offline page needed nothing outside the cache (failed: " + JSON.stringify(failed) + ")");
      const shot = path.join(SHOTS, "offline-" + width + ".png"); await p.screenshot({ path: shot });
      const tryBox = await p.locator("#hb-try-again").boundingBox();
      ok(tryBox && tryBox.height >= 48 && tryBox.width >= 48, width + ": Try again is at least 48 px (" + (tryBox && Math.round(tryBox.width) + "x" + Math.round(tryBox.height)) + "), screenshot " + shot);
      // a file outside SHELL is not served from anywhere while offline (nothing else is cached or answered)
      ok(await p.evaluate(() => fetch("/assets/js/members.js").then(() => "served", () => "failed")) === "failed", width + ": offline, a file outside the shell is not answered from a cache");

      // what is cached: the shell list exactly, nothing from the API, Supabase or auth
      const cache = await p.evaluate(async () => { const keys = await caches.keys(); const out = {}; for (const k of keys) out[k] = (await (await caches.open(k)).keys()).map((r) => r.url); return { keys, out }; });
      const urls = cache.out["bm-habits-shell-v1"] || [], paths = urls.map((u) => new URL(u).pathname).sort();
      ok(JSON.stringify(cache.keys) === '["bm-habits-shell-v1"]' && JSON.stringify(before) === '["bm-habits-shell-v1"]', width + ": caches.keys() is exactly ['bm-habits-shell-v1'] (" + JSON.stringify(cache.keys) + ")");
      ok(JSON.stringify(paths) === JSON.stringify(SHELL.slice().sort()) && urls.every((u) => u.startsWith(m.BASE + "/") && !new URL(u).search), width + ": its requests are exactly the SHELL list (" + paths.length + " of " + SHELL.length + ")");
      ok(!urls.some((u) => /\/rest\/v1|\/auth\/v1|\/api\//.test(u)), width + ": no cached request is from /rest/v1, /auth/v1 or /api/");
      ok((await p.evaluate(() => window.__pm ? window.__pm.length : 0)) === 0, width + ": the offline page and the app never called pushManager");

      // back online: Try again loads Today
      p.off("requestfailed", onFail);
      await m.ctx.setOffline(false);
      await p.click("#hb-try-again");
      const back = await p.waitForSelector(".hb-counters, .hb-daypanel", { timeout: 15000 }).then(() => true, () => false);
      ok(back && !(await p.$("#hb-try-again")), width + ": back online, Try again loads the app again (" + new URL(p.url()).pathname + new URL(p.url()).search + ")");

      // online, a shell file is fetched from the network first and the cached copy refreshed (never stale CSS)
      const fresh = await p.evaluate(async () => {
        const c = await caches.open("bm-habits-shell-v1");
        await c.put("/assets/css/site.css", new Response("/*stale*/", { headers: { "content-type": "text/css" } }));
        const served = await (await fetch("/assets/css/site.css")).text();
        await new Promise((r) => setTimeout(r, 300));
        const kept = await (await c.match("/assets/css/site.css")).text();
        await fetch("/assets/css/site.css?v=2"); await fetch("/assets/js/members.js");
        const n = (await c.keys()).length;
        return { stale: served === "/*stale*/", len: served.length, refreshed: kept === served, n };
      });
      ok(!fresh.stale && fresh.len > 1000 && fresh.refreshed, width + ": online, /assets/css/site.css comes from the network and refreshes the cached copy " + JSON.stringify(fresh));
      ok(fresh.n === SHELL.length, width + ": a request with a query, or for a file outside the shell, is never cached (" + fresh.n + " entries)");
      noErrors(m, "offline shell at " + width);
      await m.ctx.close();
    }
  }

  console.log("H8. One shell file missing (404): the service worker still installs, activates and controls the page");
  {
    const swSrc = fs.readFileSync(path.join(__dirname, "..", "..", "habits/sw.js"), "utf8");
    const SHELL = (swSrc.match(/var SHELL = \[([\s\S]*?)\];/)[1].match(/"[^"]+"/g) || []).map((x) => JSON.parse(x));
    const MISSING = "/assets/fonts/vt323-400.woff2", hits = [];
    const m = await open(b, { sample: false, before: (m) => m.ctx.route("**" + MISSING, (r) => { hits.push(r.request().serviceWorker() ? "worker" : "page"); return r.fulfill({ status: 404, contentType: "text/plain", body: "not found" }); }) });
    const p = m.page;
    const st = await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((r) => ({ state: r.active && r.active.state, script: new URL(r.active.scriptURL).pathname })),
      new Promise((res) => setTimeout(() => res(null), 8000))]));
    await p.reload(); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(500);
    const ctl = await p.evaluate(() => navigator.serviceWorker.controller ? new URL(navigator.serviceWorker.controller.scriptURL).pathname : null);
    ok(SHELL.includes(MISSING) && hits.includes("worker") && st && st.state === "activated" && st.script === "/habits/sw.js" && ctl === "/habits/sw.js",
      "with " + MISSING + " answering 404 to the worker, it still activates and controls the page after a reload (" + JSON.stringify({ st, ctl, hits: [...new Set(hits)] }) + ")");
    const cached = await p.evaluate(async () => (await caches.has("bm-habits-shell-v1")) ? (await (await caches.open("bm-habits-shell-v1")).keys()).map((r) => new URL(r.url).pathname) : null);
    ok(cached && !cached.includes(MISSING) && cached.length === SHELL.length - 1 && SHELL.filter((u) => u !== MISSING).every((u) => cached.includes(u)),
      "every other shell file is cached, the missing one is not (" + (cached ? cached.length : "no cache") + " of " + SHELL.length + ")");
    await m.ctx.setOffline(true);
    await p.goto(m.BASE + "/habits/").catch(() => {});
    ok(await p.waitForSelector("#hb-try-again", { timeout: 10000 }).then(() => true, () => false), "offline, the installed worker still answers with the offline page");
    await m.ctx.setOffline(false);
    noErrors(m, "a shell file missing");
    await m.ctx.close();
  }

  console.log("21. Layout (H9): Tony's Pixel aura in the members shell, with the classic layout's checks folded in");
  // the classic suite's section 7 (no sideways scroll, targets, no tiny text, keyboard, labels, focus, reduced motion),
  // now on what members see, at the house's 48 px rather than 44; and the order of the screen itself
  for (const [name, width, height] of [["360", 360, 760], ["390", 390, 844], ["640 (1280 at 200% zoom)", 640, 450], ["1280", 1280, 900]]) {
    const m = await open(b, { sample: false, width, height, weekly: true }); const p = m.page; const bad = [];
    for (const v of ["", "?view=progress", "?view=new"]) {
      await p.goto(m.BASE + "/habits/" + v); await p.waitForSelector(v === "?view=new" ? ".mb-tpl" : v ? ".hb-counters" : ".hb-daypanel", { timeout: 15000 }); await sleep(400);
      const r = await p.evaluate(() => {
        const over = document.documentElement.scrollWidth > innerWidth + 1;
        // (a control drawn under 48 px is marked here and measured below with its ::before hit area, as the a11y suite does)
        const small = [...document.querySelectorAll("#habits button, #habits a, #habits input, #habits select")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== "hidden" && e.offsetParent && !e.disabled && b.height < 47.5 && !e.matches(".hb-row .hb-name, .hb-card h3 > button"); }).map((e, i) => { e.dataset.small48 = String(i); return i; });
        const tiny = [...document.querySelectorAll("#habits *")].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.className);
        return { over, small, tiny };
      });
      if (r.over) bad.push((v || "Today") + " overflows");
      const small = [];
      for (const i of r.small) { const el = await p.$('[data-small48="' + i + '"]'); const hb = await hitbox(p, el);
        if (hb.h < 47.5) small.push((await el.evaluate((e) => e.className || e.tagName)) + ":" + Math.round(hb.w) + "x" + Math.round(hb.h)); }
      await p.evaluate(() => document.querySelectorAll("[data-small48]").forEach((e) => delete e.dataset.small48));
      if (small.length) bad.push((v || "Today") + " small targets " + small.slice(0, 4).join(","));
      if (r.tiny.length) bad.push((v || "Today") + " tiny text " + r.tiny.slice(0, 3).join(","));
    }
    ok(!bad.length, name + " px: no sideways scroll, targets 48 px tall, no tiny text" + (bad.length ? " (" + bad.join("; ") + ")" : ""));
    // the screen's order: the members header, the title row (Habits, + ADD), Today | Progress, then the aura panel with
    // Tiny, the level and XP, Daily XP, the done bar, the week strip and Earlier/Later, then the lists
    await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel"); await sleep(300);
    const order = await p.evaluate(() => {
      // (Earlier / Later has no row of its own on a phone's today: the date line holds the week controls there)
      const y = (s) => { const e = document.querySelector(s); return e ? (e.getClientRects().length ? e.getBoundingClientRect().top : s === ".hb-daypanel .hb-weeknav" && innerWidth <= 480 ? "hidden" : null) : null; };
      const parts = [".mb-header .brand-mark", ".mb-hbtop .mb-title", ".mb-hbseg", ".hb-daypanel .hb-ministage", ".hb-daypanel .hb-xp", ".hb-daypanel .hb-dxp", ".hb-daypanel .hb-count", ".hb-daypanel .hb-week", ".hb-daypanel .hb-weeknav", "#hb-main .hb-list"];
      const ys = parts.map(y).filter((v) => v !== "hidden"); return { ys, inOrder: ys.length >= parts.length - (innerWidth <= 480 ? 1 : 0) && ys.every((v, i) => v != null && (i === 0 || v >= ys[i - 1] - 1)), weekly: !!document.querySelector(".hb-weekly-main .hb-card [data-act=session]") && getComputedStyle(document.querySelector(".hb-weekly-main")).display !== "none",
        classicBits: !!document.querySelector(".hb-tabs:not([hidden])") && getComputedStyle(document.querySelector(".hb-tabs")).display !== "none" };
    });
    ok(order.inOrder && order.weekly && !order.classicBits, name + " px: header, title row, Today | Progress, then the panel (Tiny, XP, Daily XP, count, week strip, Earlier/Later) and the lists; weekly goals inline; no classic tab bar " + JSON.stringify(order.ys.map(Math.round)));
    noErrors(m, name + " px layout");
    await m.ctx.close();
  }
  {
    const m = await open(b, { sample: false, width: 1280, height: 900 }); const p = m.page;
    await p.focus(".hb-row:has-text('Take creatine') .hb-check");
    await p.keyboard.press("Space"); await settle(m, 300);
    ok(/1 \/ 4 done/.test(await p.textContent(".hb-daypanel .hb-count")) && await p.evaluate(() => document.activeElement.classList.contains("hb-check") && document.activeElement.dataset.h === "h1"), "keyboard: Space checks it off, focus stays on that habit's check");
    ok(await p.$$eval(".hb-check, .hb-plus", (bs) => bs.every((x) => (x.getAttribute("aria-label") || "").length > 5)), "completion controls have descriptive labels");
    ok(await p.evaluate(() => { const el = document.querySelector(".hb-plus"); el.focus(); return getComputedStyle(el).outlineStyle !== "none"; }), "visible focus");
    ok(await p.evaluate(() => [...document.querySelectorAll(".hb-daypanel .hb-day")].every((d) => /^\d+ /.test(d.textContent.replace(/^\D+/, "")) && !d.hasAttribute("aria-label"))), "the week strip's days are named by the number they show first (label in name)");
    noErrors(m, "keyboard");
    await m.ctx.close();
  }
  {
    const m = await open(b, { sample: false, width: 390, reduced: true }); const p = m.page;
    ok(await p.evaluate(() => document.getAnimations().length === 0), "reduced motion: nothing animates on Today");
    await m.ctx.close();
  }

  console.log("22. H9 polish: Tiny is the aura card's hero, whole pixels on 1x, 2x and 3x screens; a done row is one line");
  // his art is 48 x 88 (assets/js/characters.js): on every screen density the hero shows him 88 CSS px tall (Tony,
  // 2026-12-23: 176 was too big), a whole number of screen pixels per art pixel (1 at 1x, 2 at 2x, 3 at 3x)
  for (const [width, dpr] of [[360, 1], [390, 2], [360, 3], [1280, 1]]) {
    const m = await open(b, { sample: false, width, dpr }); const p = m.page; const got = [];
    for (const v of ["", "?view=progress"]) {
      if (v) { await p.goto(m.BASE + "/habits/" + v); await p.waitForSelector(".hb-counters", { timeout: 15000 }); await sleep(300); }
      got.push(await p.evaluate(() => { const c = document.querySelector("#hb-char canvas.bm-char"), r = c.getBoundingClientRect();
        return { h: r.height, w: r.width, k: r.height * devicePixelRatio / c.height, art: c.width + "x" + c.height }; }));
    }
    ok(got.every((t) => t.art === "48x88" && Math.abs(t.h - 88) < 0.01 && Math.abs(t.w - 48) < 0.01 && Math.abs(t.k - dpr) < 0.01),
      width + " px at " + dpr + "x: Tiny is 48 x 88 on Today and Progress, " + dpr + " screen pixels per art pixel " + JSON.stringify(got));
    // check one off: its row stays one line, Undo beside the check, and the list below doesn't jump by a line of links
    const before = await p.goto(m.BASE + "/habits/").then(() => p.waitForSelector(".hb-daypanel")).then(() => sleep(300)).then(() => p.evaluate(() => document.querySelector(".hb-row").getBoundingClientRect().height));
    await tap(p, row(p, "Take creatine").locator(".hb-check")); await settle(m, 400);
    const r = await p.evaluate(() => { const rw = [...document.querySelectorAll(".hb-row.done")].find((x) => /Take creatine/.test(x.textContent)); if (!rw) return null;
      const u = rw.querySelector("[data-act=undo]"), c = rw.querySelector(".hb-check"), ub = u && u.getBoundingClientRect(), cb = c.getBoundingClientRect();
      return { h: rw.getBoundingClientRect().height, undoInCtrl: !!(u && u.closest(".hb-ctrl")), rowact: !!rw.querySelector(".hb-rowact"), dy: ub ? Math.abs((ub.top + ub.bottom) / 2 - (cb.top + cb.bottom) / 2) : null }; });
    ok(!!r && r.undoInCtrl && !r.rowact && r.dy <= 1 && Math.abs(r.h - before) <= 1, width + " px at " + dpr + "x: the done row keeps its height (" + Math.round(before) + " -> " + (r && Math.round(r.h)) + "), Undo beside its check " + JSON.stringify(r));
    noErrors(m, width + " px at " + dpr + "x hero");
    await m.ctx.close();
  }

  console.log("23. H9 icons: Habits draws the shared line icon family (BMMembers.lic); every habit icon name resolves to art");
  {
    const m = await open(b, { sample: false, width: 390 }); const p = m.page;
    const r = await p.evaluate(() => {
      const H = window.__habits.icons, A = window.BMLineIcons || {}, box = document.createElement("div");
      const art = (html) => { box.innerHTML = html; const svg = box.querySelector("svg"); return { ic: svg && svg.getAttribute("data-ic"), lic: !!(svg && svg.classList.contains("mb-lic")), n: svg ? svg.querySelectorAll("path, circle, rect, line, polyline, polygon, ellipse").length : 0 }; };
      const names = H.names.concat(Object.keys(H.alias)), bad = [];
      names.forEach((n) => { const want = H.alias[n] || n, a = art(H.hicon(n)); if (!A[want] || !A[want].trim() || a.ic !== want || !a.lic || !a.n) bad.push(n + "->" + want + " " + JSON.stringify(a)); });
      ["back", "bell", "check", "next", "phone", "plus", "ring", "share", "star", "pen"].forEach((n) => { const a = art(H.icon(n)); if (!A[n] || a.ic !== n || !a.n) bad.push("ui:" + n + " " + JSON.stringify(a)); });
      const unknown = art(H.hicon("no-such-icon"));
      const rows = [...document.querySelectorAll(".hb-row .hb-ic svg")].map((s) => s.classList.contains("mb-lic") && !!s.getAttribute("data-ic"));
      return { count: names.length, bad, unknown, rows };
    });
    ok(r.count >= 24 && !r.bad.length, "every habit icon name (" + r.count + ", aliases apple/flame/scale/tape included) and every UI icon draws non-empty art from the family" + (r.bad.length ? " -> " + r.bad.join("; ") : ""));
    ok(r.unknown.ic === "check" && r.unknown.n > 0, "an icon name the family doesn't have draws the check " + JSON.stringify(r.unknown));
    ok(r.rows.length >= 4 && r.rows.every(Boolean), "Today's row icons are line icons (" + r.rows.length + ")");
    noErrors(m, "line icons");
    await m.ctx.close();
  }
  {
    // the classic demo page loads neither members.js nor line-icons.js: it keeps its own drawings
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(BASE_URL() + "/habits/demo/"); await p.waitForSelector(".hb-row .hb-ic svg", { timeout: 15000 });
    const d = await p.evaluate(() => ({ lic: !!window.BMLineIcons, svgs: [...document.querySelectorAll(".hb-row .hb-ic svg")].map((s) => s.getAttribute("viewBox") + ":" + s.innerHTML.length) }));
    ok(!d.lic && d.svgs.length >= 1 && d.svgs.every((x) => /^0 0 24 24:[1-9]/.test(x)), "the demo page falls back to its own icons " + JSON.stringify(d.svgs.slice(0, 3)));
    ok(!errs.length, "the demo page: no page errors" + (errs.length ? " (" + errs.join(" | ") + ")" : ""));
    await ctx.close();
  }

  console.log("24. H9: checking off one habit after another, the next row's check is tappable at once, under no Undo bar and with no scroll");
  // After a check-off the next row moves up into the slot just tapped. A raw tap at that check's centre (no scrolling
  // first, unlike tap()) must land on it and count. At 390 x 844 the first row is above the fold at the top of the page;
  // at 360 x 780 it starts under the tab bar, so it is first scrolled to just above the tab bar, the lowest place a finger can reach it.
  for (const [w, h] of [[390, 844], [360, 780]]) {
    const m = await open(b, { width: w, height: h, sample: false }); const p = m.page;
    const first = p.locator(".hb-row:not(.done) .hb-check[aria-pressed=false]").first();
    if (w === 360) await first.evaluate((e) => { const t = document.querySelector(".mb-tabs").getBoundingClientRect().top; window.scrollBy(0, e.getBoundingClientRect().bottom - (t - 8)); });
    const pre = await first.evaluate((e) => { const r = e.getBoundingClientRect(); return { y: scrollY, h: e.dataset.h, bottom: r.bottom, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top, n: +document.querySelector(".hb-count b").textContent }; });
    ok(pre.bottom <= pre.tabs && (w !== 390 || pre.y === 0), w + ": the first check is in reach above the tab bar" + (w === 390 ? " at the top of the page" : "") + " " + JSON.stringify(pre));
    const b1 = await first.boundingBox(); await p.mouse.click(b1.x + b1.width / 2, b1.y + b1.height / 2);
    await p.waitForSelector(".mb-hbundo", { timeout: 3000 });
    const nx = await p.evaluate(() => {
      const c = document.querySelector(".hb-row:not(.done) .hb-check[aria-pressed=false]"), r = c.getBoundingClientRect(), u = document.querySelector(".mb-hbundo").getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { y: scrollY, h: c.dataset.h, check: [r.left, r.top, r.right, r.bottom].map(Math.round), bar: [u.left, u.top, u.right, u.bottom].map(Math.round),
        clear: r.right <= u.left || r.left >= u.right || r.bottom <= u.top || r.top >= u.bottom, hitCheck: !!hit && c.contains(hit), hit: hit ? hit.className || hit.tagName : null };
    });
    ok(nx.h !== pre.h && nx.y === pre.y, w + ": the bar is up and nothing scrolled (scrollY " + pre.y + " -> " + nx.y + "); the next check is " + nx.h);
    ok(nx.hitCheck, w + ": the point at the next check's centre is the check, not the Undo bar (" + nx.hit + "; check " + JSON.stringify(nx.check) + ", bar " + JSON.stringify(nx.bar) + ")");
    ok(nx.clear, w + ": no part of the next check is under the Undo bar (check " + JSON.stringify(nx.check) + ", bar " + JSON.stringify(nx.bar) + ")");
    // the narrow bar's words: no name ("Ta…" said nothing), the full name kept for the screen reader, and the dots in VT323 itself
    await p.waitForSelector(".mb-hbundo .mb-hbundo-x", { timeout: 3000 });
    const words = await p.evaluate(() => { const u = document.querySelector(".mb-hbundo");
      return { fit: u.classList.contains("mb-hbundo-fit"), seen: [...u.children].filter((e) => !e.matches(".hb-sr") && e.getClientRects().length).map((e) => e.innerText.trim()).join(" "), sr: u.querySelector(".hb-sr").textContent, over: u.scrollWidth > u.clientWidth + 1 }; });
    ok(words.fit && /^Done · \+\d+ XP · UNDO$/i.test(words.seen) && / done\. $/.test(words.sr) && words.sr.length > 7 && !words.over,
      w + ": the narrow bar reads \"" + words.seen + "\" with nothing cut, and a screen reader hears \"" + words.sr + "Undo.\"");
    const cdp = await m.ctx.newCDPSession(p); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
    const dom = await cdp.send("DOM.getDocument", { depth: -1 }), dots = await cdp.send("DOM.querySelectorAll", { nodeId: dom.root.nodeId, selector: ".mb-hbundo .mb-hbundo-s" });
    const dotFonts = [];
    for (const id of dots.nodeIds) dotFonts.push(...(await cdp.send("CSS.getPlatformFontsForNode", { nodeId: id })).fonts.map((f) => f.familyName + (f.isCustomFont ? "" : " (system)")));
    ok(dots.nodeIds.length === 2 && dotFonts.length && dotFonts.every((f) => /VT323/.test(f) && !/system/.test(f)), w + ": both dots are drawn in VT323, not a system font (" + dotFonts.join(", ") + ")");
    await cdp.detach();
    const c2 = p.locator('.hb-check[data-h="' + nx.h + '"]'), b2 = await c2.boundingBox();
    await p.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2); await sleep(150);
    const post = await p.evaluate((hid) => ({ pressed: document.querySelector('.hb-check[data-h="' + hid + '"]').getAttribute("aria-pressed"), n: +document.querySelector(".hb-count b").textContent }), nx.h);
    ok(post.pressed === "true" && post.n === pre.n + 2, w + ": that raw tap counts: the row is done and the counter goes " + pre.n + " -> " + post.n);
    if (w === 390) {
      // the room kept under the list for the bar goes with it
      await settle(m, 300);
      const up = await p.evaluate(() => ({ bar: !!document.querySelector(".mb-hbundo"), pad: getComputedStyle(document.querySelector(".hb")).paddingBottom, doc: document.documentElement.scrollHeight }));
      await p.waitForFunction(() => !document.querySelector(".mb-hbundo"), null, { timeout: 8000 }).catch(() => {}); await sleep(100);
      const gone = await p.evaluate(() => ({ bar: !!document.querySelector(".mb-hbundo"), pad: getComputedStyle(document.querySelector(".hb")).paddingBottom, doc: document.documentElement.scrollHeight }));
      ok(up.bar && parseFloat(up.pad) > 16 && !gone.bar && gone.pad === "16px" && gone.doc < up.doc, w + ": once the bar has gone, so has its extra space under the list (padding " + up.pad + " -> " + gone.pad + ", page " + up.doc + " -> " + gone.doc + " px)");
    }
    noErrors(m, w + ": next check after a check-off");
    await m.ctx.close();
  }

  await b.close();
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
