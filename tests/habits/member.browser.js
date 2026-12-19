// Habits in the members layout (what an allowlisted tester really sees), on the members stand-in
// (tests/members-harness.js): its check-ins answer like the habits migration (versions, conflicts, receipts, date
// checks), with per-RPC latency and failures and a clock shared with page.clock. Synthetic data only.
//   python3 -m http.server 8765   (in the repo), then   BASE=http://localhost:8765 node tests/habits/member.browser.js
// Prints "N passed, M failed"; exits 1 when anything failed.
//
// H2 Ticking off and Undo: the write queue (check, Undo and keyboard repeats end on the last intent), real conflicts
// only, rapid quick adds, refresh during a write, XP order across habits, failed saves, midnight, the Undo bar.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { member, standIn, SEEDS } = require("../members-harness");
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
async function open(b, o = {}) {
  const today = o.today || utcDay(o.clockAt != null ? o.clockAt : Date.now());
  const m = await member(b, Object.assign({ tester: true, reduced: true, seed: seedFor(today, o.entries, o.weekly) }, o));
  if (o.clockAt != null) await m.clock(o.clockAt);
  if (o.init) await m.page.addInitScript(o.init);
  await m.page.goto(m.BASE + "/habits/" + (o.qs || ""));
  await m.page.waitForSelector(o.wait || ".mb-hbday", { timeout: 15000 });
  await sleep(500);
  m.today = today;
  // what the page shows, sampled every 25 ms: toasts, and (when asked) a row's check state and the Daily XP figure
  if (o.sample !== false) await m.page.evaluate(() => {
    const S = window.__seen = { toasts: [], pressed: [], xp: [] };
    setInterval(() => {
      const t = document.querySelector(".hb-toast"); if (t && !t.hidden && S.toasts[S.toasts.length - 1] !== t.textContent) S.toasts.push(t.textContent);
      if (S.watch) { const r = [...document.querySelectorAll(".hb-row")].find((x) => x.textContent.includes(S.watch)); const c = r && r.querySelector(".hb-check"); if (c) S.pressed.push(c.getAttribute("aria-pressed")); }
      const sec = [...document.querySelectorAll(".mb-hbsec")].find((x) => /Done today/.test(x.textContent));
      const mt = sec && sec.textContent.match(/([\d,]+) \/ ([\d,]+) daily XP/); if (mt) S.xp.push(+mt[1].replace(/,/g, ""));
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
async function tap(p, loc) { const bx = await loc.boundingBox(); await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); }
async function settle(m, ms) { await sleep(ms || 300); await m.page.waitForFunction(() => !document.querySelector(".hb-busy, [aria-busy=true]"), null, { timeout: 10000 }).catch(() => {}); await sleep(200); }
const conflictToast = (s) => s.toasts.some((t) => /another device/i.test(t));
const noErrors = (m, label) => ok(!m.errors.length, label + ": no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
function contrast(fg, bg) {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v = +v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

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
    const plus = row(p, "Steps").locator(".hb-plus"), bx = await plus.boundingBox();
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
    const m = await open(b); const p = m.page;
    m.setLatency("habit_set_done", { before: 600 });              // the write lands late: a reload in between doesn't have it yet
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await p.evaluate(() => { window.__seen.watch = "Take creatine"; window.__seen.pressed = []; });
    await sleep(100);
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await settle(m, 1500);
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
      ok(await p.textContent(".mb-hbdate") === L.longDate(oldDay), "before midnight: " + await p.textContent(".mb-hbdate"));
      await m.advance(40000);
      await sleep(1500);
      ok(await p.textContent(".mb-hbdate") === L.longDate(newDay), "40 s later, no reload or visibility change: the heading shows " + await p.textContent(".mb-hbdate"));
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
      ok(await p.textContent(".mb-hbdate") === L.longDate(newDay), "and Today moved on to " + await p.textContent(".mb-hbdate"));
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
      ok(!calls(m, "habit_set_amount").some((c) => c.p_date === oldDay) && await p.textContent(".mb-hbdate") === L.longDate(newDay), "Edit amount saved at 00:00:02: nothing written to " + oldDay + " (" + JSON.stringify(calls(m, "habit_set_amount")) + "), Today moved on");
      await m.ctx.close();
    }
    {
      const m = await open(b, { clockAt: T, sample: false, entries: [{ habit_id: "h1", local_date: oldDay, value: 0, skipped: true }] }); const p = m.page;
      await p.clock.pauseAt(mid.getTime() - 5000); m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      const un = p.locator("[data-act=unskip]").first();
      ok(await un.getAttribute("data-d") === oldDay, "00:00:02, the old day's Unskip still on screen");
      await tapIn(p, un); await sleep(1200);
      ok(!calls(m, "habit_set_skip").some((c) => c.p_date === oldDay) && await p.textContent(".mb-hbdate") === L.longDate(newDay), "Unskip at 00:00:02: nothing written to " + oldDay + " (" + JSON.stringify(calls(m, "habit_set_skip")) + "), Today moved on");
      noErrors(m, "old-day writes after midnight");
      await m.ctx.close();
    }
    // (d) back to the page on a new day: Today moves on and this device's reminder status is checked again, as before
    {
      const spy = () => { let hp; Object.defineProperty(window, "HabitPush", { configurable: true, get() { return hp; }, set(v) { const c = v.check; v.check = function () { window.__pushChecks = (window.__pushChecks || 0) + 1; return c.apply(this, arguments); }; hp = v; } }); };
      const m = await open(b, { clockAt: T, sample: false, init: spy }); const p = m.page;
      await p.clock.pauseAt(mid.getTime() - 5000); m.setNow(mid.getTime() - 5000);
      await p.clock.runFor(7000); m.setNow(mid.getTime() + 2000);
      const n0 = await p.evaluate(() => window.__pushChecks || 0);
      await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await sleep(1000);
      const n1 = await p.evaluate(() => window.__pushChecks || 0);
      ok(n0 > 0 && n1 > n0 && await p.textContent(".mb-hbdate") === L.longDate(newDay), "visible again after midnight: Today moves on and the device check runs again (" + n0 + " -> " + n1 + ")");
      noErrors(m, "visible on a new day");
      await m.ctx.close();
    }
  }

  console.log("8. The Undo bar: contrast and size");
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

  console.log("9. Saving controls that can still be tapped keep full contrast");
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

  await b.close();
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
