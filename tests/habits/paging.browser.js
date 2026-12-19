// Habits history paging: the REAL data layer (assets/js/habits/data.js, no demo backend) against a stand-in
// staging project whose tables answer like PostgREST with Supabase's 1,000-row cap (tests/lib/postgrest-fake.js).
// Seeds 5 daily habits x 300 days = 1,500 habit_entries, then checks that Today's count, every habit's 28-day
// grids, completion rates, the Check-ins total and the badges equal a reference computed from all 1,500 rows with
// the app's own rules (assets/js/habits/logic.js). A data layer that reads habit_entries in one request only ever
// sees the first 1,000 rows, so those numbers come out wrong.
//
//   python3 -m http.server 8765   (in the repo), then   BASE=http://localhost:8765 node tests/habits/paging.browser.js
// Prints "N passed, M failed"; exits 1 when anything failed.
const { chromium } = require("playwright");
const path = require("path");
const PG = require("../lib/postgrest-fake");
const L = require(path.join(__dirname, "..", "..", "assets/js/habits/logic.js"));

const BASE = process.env.BASE || "http://localhost:8765";
const SB = "https://hbpage.supabase.co", KEY = "sb-hbpage-auth-token";
const MAX_ROWS = 1000;                      // Supabase's db-max-rows: rows per read
const UID = "7a1b2c3d-0000-4000-8000-00000000beef";
const XP_TOTAL = 2000;                       // the XP ledger is not under test here (level 3)
const DAYS = 300;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const show = (v) => (typeof v === "string" ? v : JSON.stringify(v));
// one check: label, the value computed from all 1,500 rows, the value the page shows
const eq = (label, expected, seen) => ok(show(expected) === show(seen), label + (show(expected) === show(seen) ? ": " + show(seen) : ": expected " + show(expected) + ", saw " + show(seen)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
const num = (s) => Number(String(s).replace(/[^0-9.-]/g, ""));

// ---------- the seeded account ----------
const utcToday = () => new Date().toISOString().slice(0, 10);
function seed(today) {
  const start = L.addDays(today, -(DAYS - 1));
  const H = (id, name, template, icon, kind, unit, quick, target, so) => ({
    habit: { id, user_id: UID, name, template, icon, color: "lavender", kind, unit, quick_add: quick, cadence: "daily", start_date: start, archived_at: null, archived_on: null,
      reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: so, version: 1, created_at: start + "T08:00:00Z" },
    rev: { id: "rev-" + id, user_id: UID, habit_id: id, effective_from: start, target, days: 127 }
  });
  const list = [
    H("hb-steps", "Steps", "steps", "steps", "amount", "steps", 1000, 8000, 1),          // Move
    H("hb-creatine", "Take creatine", "creatine", "jar", "binary", null, null, 1, 2),      // Fuel
    H("hb-calories", "Meet my calorie target", "calorie_target", "flame", "binary", null, null, 1, 3),   // Fuel
    H("hb-journal", "Journal", "journal", "pen", "binary", null, null, 1, 4),               // Focus
    H("hb-read", "Read", "read", "book", "amount", "min", 5, 20, 5)                          // Focus
  ];
  // one row per habit per day, oldest day first (the order a real table fills up in): mostly done, with some
  // skipped, missed (value 0) and part-done days; today two habits are still open
  const entries = [];
  for (let k = DAYS - 1; k >= 0; k--) {
    const d = L.addDays(today, -k);
    list.forEach((x, i) => {
      const t = x.rev.target, r = (k * 7 + i * 11) % 23;
      let value = t, skipped = false;
      if (r === 3) { value = 0; skipped = true; }
      else if (r === 8) value = 0;
      else if (r === 15) value = t > 1 ? Math.floor(t / 2) : 0;
      else if (r === 19 && t > 1) value = t + 500;
      if (k === 0 && i === 3) { value = 0; skipped = false; }
      if (k === 0 && i === 4) { value = 10; skipped = false; }
      entries.push({ id: "e" + (entries.length + 1), user_id: UID, habit_id: x.habit.id, local_date: d, value, skipped, version: 1, updated_at: d + "T12:00:00Z" });
    });
  }
  return { start, habits: list.map((x) => x.habit), revisions: list.map((x) => x.rev), entries };
}

// ---------- the reference: the app's rules (logic.js) over ALL rows ----------
function reference(db, today) {
  const habits = db.habits, revs = db.habit_revisions, ix = L.index(db.habit_entries);
  const sum = L.daySummary(habits, revs, ix, today, today);
  // Progress totals, the same walk as app.js player()
  let checks = 0, perfect = 0; const days = {}, weeks = {};
  const group = (h) => { const t = L.templateOf(h.template); return t && t.group ? t.group : "Other"; };
  habits.forEach((h) => {
    for (let d = h.start_date; d <= today; d = L.addDays(d, 1)) {
      const st = L.dayStatus(h, revs, ix, d, today).status;
      if (st === "done") { checks++; (weeks[L.weekStart(d)] = weeks[L.weekStart(d)] || {})[group(h)] = 1; }
      if (st === "done" || st === "missed" || st === "partial" || st === "pending") { const o = days[d] = days[d] || { n: 0, done: 0 }; o.n++; if (st === "done") o.done++; }
    }
  });
  Object.keys(days).forEach((d) => { if (days[d].n >= 2 && days[d].done === days[d].n) perfect++; });
  const rounded = Object.keys(weeks).some((w) => weeks[w].Move && weeks[w].Fuel && weeks[w].Focus);
  const lvl = L.levelInfo(XP_TOTAL).lvl;
  const badges = { "First step": checks >= 1, "Perfect day": perfect >= 1, "Goal week": false, "All-rounder": rounded, "Century": checks >= 100, "Sleeper Build": lvl >= 5 };
  // the same number counted straight from the rows (every day is scheduled and active): a done row reaches its target
  const target = {}; revs.forEach((r) => { target[r.habit_id] = r.target; });
  const rawDone = db.habit_entries.filter((e) => e.local_date <= today && e.value >= target[e.habit_id]).length;
  const per = {};
  const ws = L.addDays(L.weekStart(today), -21);
  habits.forEach((h) => {
    const lead = [];
    for (let k = 0; k < 28; k++) { const d = L.addDays(ws, k); lead.push(d > today ? "future" : L.dayStatus(h, revs, ix, d, today).status); }
    const r28 = L.dailyRate(h, revs, ix, L.addDays(today, -27), today, today), r91 = L.dailyRate(h, revs, ix, L.addDays(today, -90), today, today);
    per[h.id] = { name: h.name, group: group(h), lead, leadDone: lead.filter((s) => s === "done").length, grid: L.grid(h, revs, ix, today, 28).map((c) => c.status),
      quest: r28.done + " of " + r28.eligible + " days", r28, r91 };
  });
  const groups = {};
  habits.forEach((h) => { const g = per[h.id].group, x = groups[g] = groups[g] || { done: 0, n: 0 }; x.done += per[h.id].r28.done; x.n += per[h.id].r28.eligible; });
  return { count: sum.done + " of " + sum.total + " done", doneToday: sum.daily.filter((x) => x.s.status === "done").map((x) => x.habit.name).sort(),
    checks, rawDone, perfect, rounded, badges, badgeCount: Object.values(badges).filter(Boolean).length, per, groups };
}

// ---------- the stand-in staging project ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session() {
  const now = Math.floor(Date.now() / 1000), email = "paging@example.test";
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: now + 36000, iat: now, role: "authenticated", aud: "authenticated", email }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 36000, expires_at: now + 36000,
    user: { id: UID, aud: "authenticated", role: "authenticated", email, app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
}
function standIn(db, today) {
  const log = [], unknown = [];
  const me = { signed_in: true, access: true, tester: true, mode: "testers", settings: { time_zone: "UTC", reminders_paused: false, show_names: false }, today };
  const xp = { total: XP_TOTAL, today: { date: today, xp: 0, rewards: 0, max: 105 }, rules: { habit_xp: 35, daily_rewards: 3, weekly_xp: 45 } };
  const json = (status, data) => ({ status, contentType: "application/json", body: JSON.stringify(data) });
  return { log, unknown, handle(req) {
    const u = new URL(req.url), m = req.method.toUpperCase(), p = u.pathname;
    if (p.startsWith("/auth/v1/user")) return json(200, session().user);
    if (p.startsWith("/auth/v1/token")) return json(200, session());
    if (p.startsWith("/auth/v1/")) return json(200, {});
    if (p.startsWith("/rest/v1/rpc/")) {
      const fn = p.slice("/rest/v1/rpc/".length);
      log.push({ m, table: "rpc:" + fn, rows: null });
      let args = {}; try { args = JSON.parse(req.body || "{}"); } catch (e) {}
      if (fn === "habit_me" || fn === "habit_save_settings") return json(200, me);
      if (fn === "member_me") return json(200, { member: true, tester: true });
      if (fn === "habit_xp_state") return json(200, xp);
      if (fn === "habit_device_status") return json(200, { state: "none" });
      // every seeded day is inside the loaded window, so nothing is counted before p_before
      if (fn === "habit_lifetime_stats") return json(200, { before: args.p_before || null, checks: 0, perfect_days: 0, week_met: false, rounded_week: false });
      unknown.push(fn);
      return json(404, { code: "PGRST202", message: "Could not find the function public." + fn });
    }
    if (!p.startsWith("/rest/v1/")) return json(404, { message: "not found" });
    const t = p.slice("/rest/v1/".length);
    const out = PG.handle({ method: m, url: u, headers: req.headers, body: req.body }, db[t] || [], { table: t, maxRows: MAX_ROWS, visible: (row) => !row.user_id || row.user_id === UID });
    if (m !== "GET" && m !== "HEAD") db[t] = out.rows;
    log.push({ m, table: t, rows: Array.isArray(out.json) ? out.json.length : null, select: u.searchParams.get("select") });
    return { status: out.status, headers: Object.assign({ "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range" }, out.headers), body: out.body };
  } };
}

(async () => {
  const today = utcToday();
  const data = seed(today);
  const db = { habits: data.habits, habit_revisions: data.revisions, habit_entries: data.entries, habit_week_pauses: [],
    profiles: [{ user_id: UID, character: null }], saved_results: [] };
  const ref = reference(db, today);
  console.log("Seeded " + db.habit_entries.length + " habit_entries (" + db.habits.length + " daily habits x " + DAYS + " days, " + data.start + " to " + today + "), cap " + MAX_ROWS + " rows per read");

  console.log("0. The reference");
  eq("seeded rows", 1500, db.habit_entries.length);
  eq("reference check-ins equal the done rows counted directly", ref.rawDone, ref.checks);
  ok(ref.checks > 1000 && ref.badges.Century && ref.badges["Perfect day"] && ref.rounded, "the reference has more check-ins than Supabase returns in one read of 1,000 rows (" + ref.checks + "), Century, a perfect day (" + ref.perfect + ") and a rounded week");

  const sb = standIn(db, today);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, timezoneId: "UTC", serviceWorkers: "block" });
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript",
    body: "window.BM_HABITS_ENV = " + JSON.stringify({ enabled: true, supabaseUrl: SB, supabaseKey: "sb_publishable_hbpage", vapidPublicKey: null, pushReady: false, membersRule: true }) + ";" }));
  await ctx.route(SB + "/**", (route) => { const r = route.request(); return route.fulfill(sb.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() })); });
  await ctx.addInitScript(({ s, key }) => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); } }, { s: session(), key: KEY });
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (msg) => { if (msg.type() === "error" && !/Failed to load resource/.test(msg.text())) errors.push("console: " + msg.text()); });

  await p.goto(BASE + "/habits/", { waitUntil: "load" });
  const ready = await p.waitForFunction(() => window.__habits && window.__habits.state().loaded && document.querySelector(".mb-hbcount"), null, { timeout: 20000 }).then(() => true, () => false);
  ok(ready, "the member Habits page loads for a signed-in tester" + (ready ? "" : ": no Today panel after 20 s (" + clean(await p.textContent("#habits").catch(() => "")).slice(0, 160) + ")"));
  await sleep(400);

  console.log("1. The real data layer");
  ok(await p.evaluate(() => !window.__HABITS_BACKEND__ && !!window.HabitData && typeof window.HabitData.load === "function"), "no demo backend: window.HabitData is assets/js/habits/data.js");
  const reads = sb.log.filter((x) => x.m === "GET" && x.table === "habit_entries");
  const served = reads.reduce((n, x) => n + (x.rows || 0), 0);
  ok(reads.length >= 1, "habit_entries read from " + SB + " (" + reads.length + " request" + (reads.length === 1 ? "" : "s") + ", " + served + " rows served in all)");
  const loaded = await p.evaluate(() => (window.__habits.state().entries || []).length);
  eq("habit_entries the page holds", db.habit_entries.length, loaded);
  // explicit column lists for the tables that grow with every day (H3): only what the page uses, about half the bytes
  const cols = (t) => [...new Set(sb.log.filter((x) => x.m === "GET" && x.table === t).map((x) => x.select))].join(" | ");
  eq("habit_entries columns requested", "habit_id,local_date,value,skipped,version", cols("habit_entries"));
  eq("habit_revisions columns requested", "habit_id,effective_from,target,days", cols("habit_revisions"));
  eq("habit_week_pauses columns requested", "habit_id,week_start", cols("habit_week_pauses"));

  console.log("2. Today");
  if (ready) {
    eq("Today's count", ref.count, clean(await p.textContent(".mb-hbcount")));
    const doneNames = await p.evaluate(() => { const sec = [...document.querySelectorAll(".mb-hbsec")].find((x) => /Done today/.test(x.querySelector("h2").textContent)); const list = sec && sec.nextElementSibling; return list ? [...list.querySelectorAll(".hb-row .hb-name")].map((x) => x.textContent.trim()).sort() : []; });
    eq("habits under Done today", ref.doneToday, doneNames);
  } else { ok(false, "Today's count: expected " + ref.count + ", saw no page"); ok(false, "habits under Done today: expected " + show(ref.doneToday) + ", saw no page"); }

  console.log("3. Progress");
  await p.click(".mb-hbseg a[data-nav=progress], .hb-tabs a[data-nav=progress]").catch(() => {});
  const onProgress = await p.waitForSelector(".mb-pcounts", { timeout: 8000 }).then(() => true, () => false);
  ok(onProgress, "Progress opens");
  const counts = onProgress ? await p.$$eval(".mb-pcounts > div", (ds) => Object.fromEntries(ds.map((d) => [d.querySelector("span").textContent.trim(), d.querySelector("b").textContent.trim()]))) : {};
  eq("Check-ins (all-time)", ref.checks, num(counts["Check-ins"]));
  eq("Badges in the counts", ref.badgeCount + " / 6", clean(counts.Badges));
  const badges = onProgress ? await p.$$eval(".hb-badgecard .hb-badge", (ls) => Object.fromEntries(ls.map((l) => [l.querySelector("b").textContent.trim(), l.classList.contains("on")]))) : {};
  eq("badges unlocked", ref.badges, badges);
  const stats = onProgress ? await p.$$eval(".hb-stats .hb-stat", (ls) => Object.fromEntries(ls.map((l) => [l.querySelector(".hb-ab span").textContent.trim(), l.querySelector(".hb-stsub").textContent.trim()]))) : {};
  ["Move", "Fuel", "Focus"].forEach((g) => { const x = ref.groups[g]; eq(g + " stats, last 28 days", x.done + " of " + x.n + " check-ins", clean(stats[g])); });

  console.log("4. Each habit's history");
  for (const h of db.habits) {
    const r = ref.per[h.id];
    const picked = onProgress && await p.click('.hb-quest[data-quest="' + h.id + '"]').then(() => true, () => false);
    await sleep(250);
    if (!picked) { ok(false, r.name + ": quest not found in the Quest log"); continue; }
    const v = await p.evaluate(() => ({
      pick: document.querySelector(".mb-pcpick") ? (document.querySelector(".mb-pcpick").getAttribute("aria-label") || "").replace(/\. Show the next habit$/, "") : "",
      lead: [...document.querySelectorAll(".mb-pcgrid .mb-pc")].map((x) => x.className.replace(/^mb-pc\s*/, "")),
      leadDone: document.querySelector(".mb-pctop b") ? document.querySelector(".mb-pctop b").textContent.trim() : "",
      grid: [...document.querySelectorAll("#hb-quest .hb-grid .hb-cell")].map((x) => x.className.replace(/^hb-cell\s*/, ""))
    }));
    const quest = clean(await p.textContent('.hb-quest[data-quest="' + h.id + '"] .hb-qsub').catch(() => ""));
    eq(r.name + ": shown in the lead grid", r.name, v.pick);
    eq(r.name + ": 28-day lead grid (" + L.addDays(L.weekStart(today), -21) + " on)", r.lead.join(","), v.lead.join(","));
    eq(r.name + ": days done in the lead grid", String(r.leadDone), v.leadDone);
    eq(r.name + ": Last 28 days grid", r.grid.join(","), v.grid.join(","));
    eq(r.name + ": Quest log, last 28 days", r.quest, quest);
    await p.selectOption("#hb-pr", "91").catch(() => {});
    await sleep(250);
    const tiles = await p.$$eval("#hb-quest .hb-tiles .hb-tile", (ts) => Object.fromEntries(ts.map((t) => [t.querySelector("span").textContent.trim(), t.querySelector("b").textContent.trim()]))).catch(() => ({}));
    const rate = clean(await p.textContent("#hb-quest .hb-rate .hb-small").catch(() => ""));
    eq(r.name + ": 13 weeks, done / missed / skipped", [r.r91.done, r.r91.missed, r.r91.skipped].join(" / "), [tiles.Done, tiles.Missed, tiles.Skipped].join(" / "));
    eq(r.name + ": 13 weeks, completion", r.r91.done + " of " + r.r91.eligible + " planned check-ins", rate);
  }

  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  if (sb.unknown.length) console.log("  (functions the stand-in doesn't model, answered 404: " + [...new Set(sb.unknown)].join(", ") + ")");
  await ctx.close();

  console.log("5. A history too large to page through (50 requests per table)");
  {
    // the same 1,500 rows behind a cap of 10 rows per read: habit_entries would need 151 requests
    const small = standIn(db, today), cap = 10;
    const handle = small.handle;
    small.handle = (req) => {
      const u = new URL(req.url);
      if (!u.pathname.startsWith("/rest/v1/habit_entries")) return handle(req);
      const out = PG.handle({ method: req.method.toUpperCase(), url: u, headers: req.headers, body: req.body }, db.habit_entries, { table: "habit_entries", maxRows: cap, visible: (row) => row.user_id === UID });
      small.log.push({ m: req.method.toUpperCase(), table: "habit_entries", rows: Array.isArray(out.json) ? out.json.length : null });
      return { status: out.status, headers: Object.assign({ "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range" }, out.headers), body: out.body };
    };
    const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, timezoneId: "UTC", serviceWorkers: "block", reducedMotion: "reduce" });
    await c2.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript",
      body: "window.BM_HABITS_ENV = " + JSON.stringify({ enabled: true, supabaseUrl: SB, supabaseKey: "sb_publishable_hbpage", vapidPublicKey: null, pushReady: false, membersRule: true }) + ";" }));
    await c2.route(SB + "/**", (route) => { const r = route.request(); return route.fulfill(small.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() })); });
    await c2.addInitScript(({ s, key }) => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); } }, { s: session(), key: KEY });
    const p2 = await c2.newPage(); const errs2 = [];
    p2.on("pageerror", (e) => errs2.push(e.message));
    await p2.goto(BASE + "/habits/", { waitUntil: "load" });
    const shown = await p2.waitForFunction(() => /Couldn.t load all of your history\. Try again\./.test(document.body.innerText), null, { timeout: 20000 }).then(() => true, () => false);
    const pages = small.log.filter((x) => x.m === "GET" && x.table === "habit_entries").length;
    ok(shown, "the page says 'Couldn\u2019t load all of your history. Try again.' instead of showing part of it");
    ok(pages === 50, "habit_entries stops after 50 requests (" + pages + ")");
    ok(await p2.locator("[data-act=reload]").isVisible().catch(() => false), "with a Retry button");
    ok(await p2.evaluate(() => !(window.__habits && window.__habits.state().loaded)), "nothing partial was loaded");
    ok(!errs2.length, "no page errors" + (errs2.length ? ": " + errs2.join(" | ") : ""));
    if (process.env.SHOTS) {
      for (const [w, h] of [[390, 844], [1280, 900]]) {
        const c3 = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, timezoneId: "UTC", serviceWorkers: "block", reducedMotion: "reduce" });
        await c3.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BM_HABITS_ENV = " + JSON.stringify({ enabled: true, supabaseUrl: SB, supabaseKey: "sb_publishable_hbpage", vapidPublicKey: null, pushReady: false, membersRule: true }) + ";" }));
        await c3.route(SB + "/**", (route) => { const r = route.request(); return route.fulfill(small.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() })); });
        await c3.addInitScript(({ s, key }) => { localStorage.setItem(key, JSON.stringify(s)); }, { s: session(), key: KEY });
        const p3 = await c3.newPage();
        await p3.goto(BASE + "/habits/", { waitUntil: "load" });
        await p3.waitForFunction(() => /Couldn.t load all of your history/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
        await sleep(800);
        await p3.screenshot({ path: require("path").join(process.env.SHOTS, "habits-history-too-large-" + w + ".png") });
        await c3.close();
      }
    }
    await c2.close();
  }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("  FAIL", "the suite crashed: " + (e && e.stack || e)); console.log(`\n${pass} passed, ${fail + 1} failed`); process.exit(1); });
