// Members test harness (tests/members.browser.js): a fake member on a stand-in staging database. No network, synthetic data only.
const BASE = process.env.BASE || "http://localhost:8765", SB = "https://bmreview.supabase.co", KEY = "sb-bmreview-auth-token";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sessionFor(uid, email, provider) {
  const now = Math.floor(Date.now() / 1000);
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: uid, exp: now + 36000, iat: now, role: "authenticated", aud: "authenticated", email }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 36000, expires_at: now + 36000,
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
async function member(browser, o = {}) {
  const phone = o.width ? o.width <= 500 : o.phone !== false;
  const ctx = await browser.newContext(phone ? { viewport: { width: o.width || 390, height: o.height || 844 }, deviceScaleFactor: o.dpr || 2, isMobile: true, hasTouch: true, reducedMotion: o.reduced ? "reduce" : "no-preference" }
    : { viewport: { width: o.width || 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: o.reduced ? "reduce" : "no-preference" });
  const uid = o.uid || "11111111-2222-3333-4444-555555555555";
  const db = Object.assign({ habits: [], habit_revisions: [], habit_entries: [] }, typeof o.seed === "function" ? o.seed() : (SEEDS[o.seed || "established"])());
  Object.keys(db).forEach((t) => db[t].forEach((r) => { if (r.user_id === "U" || (r.user_id == null && ["profiles", "weight_log", "saved_results", "body_measurements"].includes(t))) r.user_id = uid; }));
  const log = []; let fail = o.fail || {}; let slow = o.slow || 0, current = uid, memberDown = !!o.memberDown;
  const session = sessionFor(uid, o.email || "member@example.com", o.provider);
  // accounts on this device: the first one, plus any added with signInAs(); membership per account (invite-only beta)
  const sessions = { [uid]: session }, members = new Set(o.member === false ? [] : [uid]);
  const PRIVATE = ["profiles", "weight_log", "saved_results", "body_measurements"];
  const caller = (r) => { const h = r.headers()["authorization"] || ""; const tok = h.replace(/^Bearer /, "").split("."); try { return JSON.parse(Buffer.from(tok[1], "base64url").toString()).sub || null; } catch (e) { return null; } };
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: `window.BM_HABITS_ENV=${JSON.stringify({ enabled: true, supabaseUrl: SB, supabaseKey: "sb_publishable_review", vapidPublicKey: null, pushReady: false, membersRule: !!o.membersRule })};` }));
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.__ph=[];window.posthog={init(){},register(a){__ph.push(['register',a])},capture(n,p){__ph.push(['capture',n,p])},identify(i,p){__ph.push(['identify',i,p])},reset(){},get_distinct_id(){return 'anon'}};" }));
  await ctx.route(SB + "/**", async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), json = (s, d) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(d) });
    log.push({ m, path: u.pathname, q: u.search, body: r.postData() });
    const who = caller(r), meS = sessions[who] || session;
    if (u.pathname.startsWith("/auth/v1/user")) return json(200, meS.user);
    if (u.pathname.startsWith("/auth/v1/token")) return json(200, sessions[current] || session);
    if (u.pathname === "/rest/v1/rpc/member_me" && memberDown) return json(503, { message: "upstream unavailable" });
    if (u.pathname === "/rest/v1/rpc/member_me") return o.noMemberRule ? json(404, { code: "PGRST202", message: "Could not find the function public.member_me without parameters" }) : json(200, { member: members.has(who), tester: !!o.tester && who === uid });
    if (u.pathname.startsWith("/auth/v1/")) return json(200, {});
    const tzToday = (() => { const d = new Date(); return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0"); })();
    const me = { signed_in: true, tester: !!o.tester, settings: { time_zone: "UTC", reminders_paused: false, show_names: false }, today: tzToday };
    if (u.pathname === "/rest/v1/rpc/habit_me") return o.noHabits ? json(404, { message: "Could not find the function public.habit_me" }) : json(200, me);
    if (u.pathname === "/rest/v1/rpc/habit_save_settings") return json(200, me);
    if (u.pathname === "/rest/v1/rpc/habit_device_status") return json(200, { state: "none" });
    // a small stand-in for the XP ledger (the real rules are tested in tests/habits/db.test.js): 35 XP for each habit
    // done today, up to 3 a day; undo takes it back. 1,390 XP from earlier days.
    const xpState = () => {
      const doneToday = new Set(db.habit_entries.filter((e) => e.local_date === tzToday && !e.skipped && e.value >= (((db.habit_revisions || []).find((r) => r.habit_id === e.habit_id) || {}).target || 1)).map((e) => e.habit_id));
      const n = Math.min(doneToday.size, 3);
      return { total: 1390 + 35 * n, today: { date: tzToday, xp: 35 * n, rewards: n, max: 105 }, rules: { habit_xp: 35, daily_rewards: 3, weekly_xp: 45 } };
    };
    if (u.pathname === "/rest/v1/rpc/habit_xp_state") return json(200, xpState());
    if (u.pathname === "/rest/v1/rpc/habit_set_done" || u.pathname === "/rest/v1/rpc/habit_add_amount") {
      if (slow) await new Promise((res) => setTimeout(res, slow));
      const a = JSON.parse(r.postData() || "{}"); let e = db.habit_entries.find((x) => x.habit_id === a.p_habit && x.local_date === a.p_date);
      if (!e) { e = { habit_id: a.p_habit, user_id: uid, local_date: a.p_date, value: 0, skipped: false, version: 0 }; db.habit_entries.push(e); }
      e.value = u.pathname.endsWith("set_done") ? (a.p_done ? 1 : 0) : e.value + (a.p_delta || 0); e.version++;
      return json(200, Object.assign({}, e, { xp: xpState() }));
    }
    if (u.pathname.startsWith("/rest/v1/rpc/")) return json(200, null);
    const t = u.pathname.replace("/rest/v1/", "");
    if (slow) await new Promise((res) => setTimeout(res, slow));
    if (fail[t + ":" + m] > 0) { fail[t + ":" + m]--; return json(503, { message: "down" }); }
    // the database's rules, in small: private tables show and take only the caller's own rows, and only for members
    if (PRIVATE.includes(t)) {
      if (!members.has(who)) return m === "GET" || m === "HEAD" ? json(200, []) : json(403, { code: "42501", message: 'new row violates row-level security policy "members only"' });
      db[t] = db[t] || [];
    }
    let rows = PRIVATE.includes(t) ? (db[t] || []).filter((x) => x.user_id === who) : (db[t] || []);
    const filt = (list) => { let out = list; u.searchParams.forEach((v, k) => { const mm = /^eq\.(.*)$/.exec(v); if (mm && !["select", "order", "limit", "on_conflict"].includes(k)) out = out.filter((x) => String(x[k]) === decodeURIComponent(mm[1])); }); return out; };
    if (m === "GET" || m === "HEAD") {
      rows = filt(rows);
      const ord = u.searchParams.get("order"); if (ord) { const [c, dir] = ord.split("."); rows = rows.slice().sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (dir === "desc" ? -1 : 1)); }
      const one = /vnd\.pgrst\.object/.test(r.headers()["accept"] || "");
      if (one) return rows.length ? json(200, rows[0]) : json(406, { code: "PGRST116", message: "no rows" });
      return json(200, rows);
    }
    if (m === "DELETE") { const gone = filt(rows); db[t] = (db[t] || []).filter((x) => gone.indexOf(x) < 0); return route.fulfill({ status: 204, body: "" }); }
    let body = []; try { body = JSON.parse(r.postData() || "[]"); } catch (e) {}
    const list = Array.isArray(body) ? body : [body], out = [];
    list.forEach((x) => {
      if (PRIVATE.includes(t) && x.user_id && x.user_id !== who) return;
      if (PRIVATE.includes(t) && !x.user_id) x.user_id = who;
      if (m === "PATCH") { filt(rows).forEach((row) => Object.assign(row, x)); return; }
      const keyCols = t === "weight_log" ? ["user_id", "logged_on"] : t === "profiles" ? ["user_id"] : t === "saved_results" ? ["user_id", "client_id"] : null;
      const hit = keyCols && (db[t] || []).find((row) => keyCols.every((c) => row[c] === x[c]));
      if (hit) { if (!/ignore-duplicates/.test(r.headers()["prefer"] || "")) Object.assign(hit, x); out.push(hit); }
      else { const nr = Object.assign({ id: t[0] + Math.random().toString(36).slice(2, 8), updated_at: new Date().toISOString(), calculated_at: new Date().toISOString() }, x); (db[t] = db[t] || []).push(nr); out.push(nr); }
    });
    return json(m === "PATCH" ? 200 : 201, out);
  });
  if (o.local) await ctx.addInitScript((l) => { if (!sessionStorage.getItem("__lw")) { localStorage.setItem("bm.weighins", JSON.stringify(l)); sessionStorage.setItem("__lw", "1"); } }, o.local);
  await ctx.addInitScript(({ s, key, signedIn }) => { window.__BM_ANALYTICS_TEST = true; if (signedIn && !sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); } }, { s: session, key: KEY, signedIn: o.signedIn !== false });
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  // a second account on the same device: its session replaces the first in this browser (as after a real switch)
  const signInAs = async (id, email, seedFn) => {
    sessions[id] = sessionFor(id, email || id.slice(0, 4) + "@example.com"); current = id;
    if (seedFn) { const extra = seedFn(); Object.keys(extra).forEach((tb) => { db[tb] = (db[tb] || []).concat(extra[tb].map((x) => Object.assign({}, x, { user_id: x.user_id === "U" ? id : x.user_id }))); }); }
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(sessions[id])]);
  };
  const signOut = async () => { await page.evaluate((k) => localStorage.removeItem(k), KEY); };
  return { ctx, page, db, log, errors, BASE, setFail: (f) => { fail = f; }, setSlow: (ms) => { slow = ms; }, signInAs, signOut,
    setMemberDown: (on) => { memberDown = on; }, setMember: (id, on) => { if (on) members.add(id); else members.delete(id); }, invite: (id) => members.add(id) };
}
module.exports = { member, SEEDS, R, day, weights, BASE };
