// Weight tracker (W2): logging and editing weigh-ins on a page left open. Midnight rollover, typed values that
// survive every automatic redraw (midnight, another tab's save, the quiet background refresh), the first-load
// failure card, the local form's unit toggle and the past-rows form; the sheet across midnight, the plausibility
// prompt, decimal commas, the per-unit range words and the edit-date hint. The CSV export's cells and its in-app
// Copy as text (W4); no weight, note or name outside a ph-no-capture region during the grow or in a sheet (W10).
// Synthetic data on the in-memory stand-in for the staging database (tests/members-harness.js). Never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/weight.browser.js
const { chromium } = require("playwright");
const { member, day, SEEDS, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
// a block that throws (a timeout, a missing element) counts as one failure and the run goes on
const step = async (fn) => { try { await fn(); } catch (e) { ok(false, "threw: " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rowsFor = (db, d) => db.weight_log.filter((w) => w.logged_on === d);
const TTL = 72 * 3600;                                     // the page clock runs up to a day ahead of the token's real clock
// 23:58 tonight (local time), so five minutes later it is tomorrow; YESTERDAY/TODAY name the days after midnight
const lateTonight = () => { const d = new Date(); d.setHours(23, 58, 0, 0); return d.getTime(); };
const YESTERDAY = day(0), TOMORROW = day(-1);
// a weigh-in kept on this device (signed out)
const lw = (k, w) => ({ date: day(k), weight: w, unit: "lb", note: "", tags: [], edited: new Date().toISOString() });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
// W11 states: predictions with dates, a reached goal (lose), maintain inside the range, 20 weigh-ins on this device
const predSeed = () => { const s = SEEDS.empty(); for (let k = 40; k >= 5; k--) s.weight_log.push({ id: "g" + k, user_id: "U", logged_on: day(k), weight: +(200 + 2 * (k - 5) / 7).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
  Object.assign(s.profiles[0], { goal_mode: "lose", weight_goal: 192, goal_start: 206, milestone_step: null }); return s; };
const reachedSeed = () => { const s = SEEDS.established(); s.saved_results = []; Object.assign(s.profiles[0], { goal_mode: "lose", weight_goal: 210, goal_start: 216 }); return s; };
const maintainSeed = () => { const rows = []; for (let k = 29; k >= 0; k--) rows.push({ id: "m" + k, user_id: "U", logged_on: day(k), weight: 180 + (k % 3) * 0.4, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
  return { profiles: [Object.assign(SEEDS.established().profiles[0], { goal_mode: "maintain", weight_goal: null, goal_start: null, goal_range_low: 175, goal_range_high: 185 })], saved_results: [], weight_log: rows }; };
const local20 = () => { const l = []; for (let k = 22; k >= 1; k--) { if (k % 7 === 3) continue; l.push(Object.assign(lw(k, +(186 - (22 - k) * 0.15 + Math.sin(k) * 0.5).toFixed(1)), { note: k === 4 ? "After a long run" : "" })); } return l.slice(-20); };
// the page goes to the background and comes back: document.visibilityState is the browser's, so it is stood in for
async function hide(p) {
  await p.evaluate(() => {
    window.__vis = "hidden";
    if (!window.__visPatched) {
      window.__visPatched = true;
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => window.__vis });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => window.__vis === "hidden" });
    }
    document.dispatchEvent(new Event("visibilitychange"));
  });
}
async function show(p) { await p.evaluate(() => { window.__vis = "visible"; document.dispatchEvent(new Event("visibilitychange")); }); }
async function crossMidnight(m) { m.sb.advanceNow(5 * 60 * 1000); await m.page.clock.fastForward("05:00"); }
async function openLocalLog(p) { if (!(await p.locator("#wt-weight").count())) { await p.click("[data-act=log-open]"); await sleep(400); } }
// a server error the client library doesn't retry by itself (supabase-js retries a GET answered 503 or 520)
const DOWN = () => ({ count: 1, status: 500, body: { message: "down" } });
const weightGets = (m) => m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/weight_log").length;

(async () => {
  const b = await chromium.launch();

  console.log("1. Midnight: the screen moves to the new day");
  await step(async () => {
    const m = await member(b, { seed: "notToday", tokenTtl: TTL, reduced: true }); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click(".mb-logfirst[data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(400);
    await p.fill("dialog.mb-sheet[open] input[name=w]", "205.0"); await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1400);
    ok(/logged today/.test(await p.textContent(".mb-loggedtop")), "before midnight: 205.0 lb logged today");
    await crossMidnight(m);
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(500);
    ok(await p.locator(".mb-logfirst[data-act=sheet]").count() === 1 && !(await p.locator(".mb-loggedtop").count()), "after midnight and a return to the page: '+ Log today's weight', no 'logged today'");
    await p.click(".mb-logfirst[data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(400);
    await p.fill("dialog.mb-sheet[open] input[name=w]", "204.6"); await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1400);
    const y = rowsFor(m.db, YESTERDAY), t = rowsFor(m.db, TOMORROW);
    ok(t.length === 1 && +t[0].weight === 204.6, "a weigh-in after midnight is saved under the new day (" + JSON.stringify(t.map((r) => [r.logged_on, r.weight])) + ")");
    ok(y.length === 1 && +y[0].weight === 205, "yesterday's row is unchanged (" + JSON.stringify(y.map((r) => r.weight)) + ")");
    ok(!m.errors.length, "midnight: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // the sheet opened in edit mode on tonight's entry before midnight, saved after: the edit stays on its own day
    const m = await member(b, { seed: "established", tokenTtl: TTL, reduced: true }); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(400);
    await crossMidnight(m);
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(400);
    ok(await p.locator("dialog.mb-sheet[open]").count() === 1, "edit sheet open across midnight: the sheet stays (no redraw under it)");
    await p.fill("dialog.mb-sheet[open] input[name=w]", "203.3"); await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1400);
    const y = rowsFor(m.db, YESTERDAY);
    ok(y.length === 1 && +y[0].weight === 203.3 && !rowsFor(m.db, TOMORROW).length, "the edit keeps yesterday's date (" + JSON.stringify(y.map((r) => [r.logged_on, r.weight])) + ")");
    ok(await p.locator(".mb-logfirst[data-act=sheet]").count() === 1, "after the edit: the header offers today's weigh-in");
    ok(!m.errors.length, "edit across midnight: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  await step(async () => {
    // the profile's weight card follows the date too: tonight's "logged today" becomes "+ Log today's weight"
    const m = await member(b, { seed: "established", tokenTtl: TTL, reduced: true }); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/profile/"); await sleep(2600);
    ok(/logged today/.test(await p.textContent("#mb-wcard")), "profile before midnight: logged today");
    await crossMidnight(m);
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }))); await sleep(500);
    ok(!/logged today/.test(await p.textContent("#mb-wcard")) && /Log today.s weight/.test(await p.textContent("#mb-wcard [data-act=log]")), "profile after midnight: '+ Log today's weight'");
    ok(!m.errors.length, "profile midnight: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("2. No wipe on resume (signed out, saved on this device)");
  const noWipe = async (name, prep, check, o) => {
    const m = await member(b, Object.assign({ signedIn: false, local: [lw(3, 184.2), lw(2, 183.6)], tokenTtl: TTL, reduced: true }, o || {})); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await step(async () => {
      await openLocalLog(p);
      await prep(p, m);
      await check(p, m);
      ok(!m.errors.length, name + ": no page errors " + m.errors.join("; "));
    });
    await m.ctx.close();
  };
  const state = (p) => p.evaluate(() => ({ w: document.querySelector("#wt-weight").value, d: document.querySelector("#wt-date").value, max: document.querySelector("#wt-date").max,
    note: document.querySelector("#wt-notetext").value, focus: document.activeElement && document.activeElement.id }));
  await noWipe("midnight, focus in the empty note", async (p, m) => {
    await p.fill("#wt-weight", "182.4"); await p.click("#wt-notetext");
    await crossMidnight(m); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(400);
  }, async (p) => {
    const s = await state(p);
    ok(s.w === "182.4" && s.d === TOMORROW && s.max === TOMORROW && s.focus === "wt-notetext", "182.4 typed, note focused, midnight: weight kept, date moves to the new today, focus back in the note (" + JSON.stringify(s) + ")");
  });
  await noWipe("(a) midnight, nothing focused", async (p, m) => {
    await p.fill("#wt-weight", "182.4"); await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await crossMidnight(m); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(400);
  }, async (p) => {
    const s = await state(p);
    ok(s.w === "182.4" && s.d === TOMORROW, "(a) blurred to the page: weight kept, date is the new today (" + JSON.stringify(s) + ")");
  });
  await noWipe("(b) midnight, weight and note", async (p, m) => {
    await p.fill("#wt-weight", "182.4"); await p.fill("#wt-notetext", "felt good");
    await crossMidnight(m); await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await sleep(400);
  }, async (p) => {
    const s = await state(p);
    ok(s.w === "182.4" && s.note === "felt good" && s.d === TOMORROW && s.focus === "wt-notetext", "(b) weight and note both survive a window focus after midnight (" + JSON.stringify(s) + ")");
  });
  await noWipe("(c) another tab saves", async (p, m) => {
    await p.fill("#wt-weight", "182.4"); await p.click("#wt-notetext");
    // a second tab of this browser saves a weigh-in for yesterday's date (the storage event reaches this page)
    const p2 = await m.ctx.newPage(); await p2.goto(m.BASE + "/robots.txt"); await sleep(300);
    await p2.evaluate((e) => { const l = JSON.parse(localStorage.getItem("bm.weighins") || "[]"); l.push(e); localStorage.setItem("bm.weighins", JSON.stringify(l)); }, lw(1, 181.8));
    await sleep(700); await p2.close();
  }, async (p) => {
    const s = await state(p), other = await p.locator(`.wt-daybtn[data-date="${day(1)}"]`).count();
    ok(s.w === "182.4" && s.focus === "wt-notetext", "(c) the other tab's save redraws the page and 182.4 survives with focus (" + JSON.stringify(s) + ")");
    ok(other === 1, "(c) the other tab's weigh-in appears in the logbook");
  });
  await noWipe("(e) editing an existing day", async (p, m) => {
    await p.fill("#wt-weight", "182.4");
    await crossMidnight(m); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(400);
  }, async (p) => {
    const s = await state(p);
    ok(s.w === "182.4" && s.d === YESTERDAY && s.max === TOMORROW, "(e) editing tonight's entry across midnight: redrawn (max is the new today), the edit keeps its day " + YESTERDAY + " (" + JSON.stringify(s) + ")");
    await p.click("form[data-form=log] button[type=submit]"); await sleep(500);
    const l = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]"));
    ok(l.filter((e) => e.date === YESTERDAY).length === 1 && l.find((e) => e.date === YESTERDAY).weight === 182.4 && !l.some((e) => e.date === TOMORROW), "(e) saving replaces that day's entry, nothing lands on the new day");
  }, { local: [lw(3, 184.2), lw(0, 183)] });

  console.log("3. The quiet background refresh (signed in)");
  await step(async () => {
    // (d) the goal form open with a typed target: back after 6 minutes away, the weigh-ins are fetched again and the form stays
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await m.clock(Date.now());
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
    await p.fill("#wt-target", ""); await p.locator("#wt-target").pressSequentially("75,5");
    const typed = await p.inputValue("#wt-target"), g0 = weightGets(m);
    await hide(p); await p.clock.fastForward("06:00"); await show(p); await sleep(900);
    ok(weightGets(m) > g0, "(d) back after 6 minutes: the weigh-ins were fetched again (" + g0 + " -> " + weightGets(m) + " reads)");
    ok(await p.locator("form[data-form=goal]").count() === 1 && typed === "75,5" && (await p.inputValue("#wt-target")) === "75,5", "(d) the goal form stays open with '75,5' as typed ('" + typed + "' -> '" + (await p.inputValue("#wt-target")) + "')");
    ok(!m.errors.length, "(d) no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a weigh-in logged on another device shows after a return from more than 5 minutes away; a short absence fetches nothing
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await m.clock(Date.now());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    m.db.weight_log.push({ id: "w-other", user_id: m.sb.uid, logged_on: day(0), weight: 204.4, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const g0 = weightGets(m);
    await hide(p); await p.clock.fastForward("02:00"); await show(p); await sleep(600);
    ok(weightGets(m) === g0 && !(await p.locator(".mb-loggedtop").count()), "back after 2 minutes: no refetch");
    await hide(p); await p.clock.fastForward("06:00"); await show(p); await sleep(900);
    ok(/204\.4 lb logged today/.test(await p.textContent("body")), "back after more than 5 minutes: the other device's weigh-in shows (204.4 lb logged today)");
    ok(!m.errors.length, "refresh: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // only the latest absence counts: a 2-minute hide, 10 minutes back on the page, then a 10-second hide fetches
    // nothing, and neither does a plain window focus with no hide at all (each checked on its own)
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await m.clock(Date.now());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const g0 = weightGets(m);
    await hide(p); await p.clock.fastForward("02:00"); await show(p); await sleep(600);
    await p.clock.fastForward("10:00"); await sleep(300);
    await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await sleep(900);
    ok(weightGets(m) === g0, "2-minute hide, 10 minutes on the page, then a window focus: no refetch (" + g0 + " -> " + weightGets(m) + " reads)");
    await hide(p); await p.clock.fastForward("00:10"); await show(p); await sleep(900);
    ok(weightGets(m) === g0, "then a 10-second hide: no refetch (" + g0 + " -> " + weightGets(m) + " reads)");
    await hide(p); await p.clock.fastForward("06:00"); await show(p); await sleep(900);
    ok(weightGets(m) > g0, "a later absence of more than 5 minutes still refetches (" + g0 + " -> " + weightGets(m) + " reads)");
    ok(!m.errors.length, "short hides: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a quiet refresh that fails keeps the screen (never the load-failure card), and the next return tries again
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await m.clock(Date.now());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    m.db.weight_log.push({ id: "w-other", user_id: m.sb.uid, logged_on: day(0), weight: 204.4, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    m.setFail({ "weight_log:GET": DOWN() });
    const g0 = weightGets(m);
    await hide(p); await p.clock.fastForward("06:00"); await show(p); await sleep(900);
    ok(weightGets(m) > g0 && !/204\.4 lb logged today/.test(await p.textContent("body")), "quiet refresh tried (a read was sent) and failed");
    ok(await p.locator("#mb-wchart").count() === 1 && !/Couldn.t load your weigh-ins/.test(await p.textContent("body")), "quiet refresh failed: the trend card stays, no load-failure card");
    await hide(p); await show(p); await sleep(900);
    ok(/204\.4 lb logged today/.test(await p.textContent("body")), "the next return tries again and the new weigh-in shows");
    ok(!m.errors.length, "failed refresh: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("4. The first load fails");
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true, failNext: { "weight_log:GET": DOWN() } }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const txt = await p.textContent("#tracker");
    ok(/Couldn.t load your weigh-ins\. Check your connection and try again\./.test(txt) && !/Couldn.t save/.test(txt), "load failure: 'Couldn't load your weigh-ins…', not the save words");
    const btn = p.locator("#tracker .mb-btn[data-act=reload]");
    ok(await btn.count() === 1 && (await btn.textContent()).trim() === "Try again", "load failure: a Try again button");
    const look = await btn.evaluate((x) => ({ shell: document.documentElement.classList.contains("mb-on"), bg: getComputedStyle(x).backgroundColor, card: getComputedStyle(x.closest(".mb-card")).backgroundColor }));
    ok(look.shell && !/rgba\(0, 0, 0, 0\)|transparent/.test(look.bg) && !/rgba\(0, 0, 0, 0\)|transparent/.test(look.card), "load failure: drawn in the Weight tab's frame, a filled button on a card (" + JSON.stringify(look) + ")");
    await btn.click(); await sleep(2400);
    ok(await p.locator("#mb-wchart").count() === 1 && /logged today/.test(await p.textContent("#tracker")), "Try again: the Weight tab renders with the data");
    ok(!m.errors.length, "load failure: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("5. The local log form and past rows");
  await step(async () => {
    const m = await member(b, { signedIn: false, local: [lw(3, 184.2)], reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await openLocalLog(p);
    await p.fill("#wt-weight", "182.4"); await p.fill("#wt-notetext", "after run"); await p.fill("#wt-date", day(1));
    await p.click("[data-unit=kg]"); await sleep(300);
    const s = await state(p);
    ok(s.w === "82.7" && s.note === "after run" && s.d === day(1) && (await p.getAttribute("[data-unit=kg]", "aria-pressed")) === "true", "182.4 lb typed, tap kg: the same weight in kg, as in the weigh-in sheet; the note and date stay (" + JSON.stringify(s) + ")");
    await p.click("[data-unit=lb]"); await sleep(300); ok((await state(p)).w === "182.4", "and back to lb: exactly 182.4 again"); await p.click("[data-unit=kg]"); await sleep(300);
    await p.fill("#wt-weight", "182.4");
    await p.click("form[data-form=log] button[type=submit]"); await sleep(500);
    // 182.4 kg against a 184.2 lb weigh-in reads like a unit mix-up: asked once, the second tap saves it as typed
    ok(/Did you mean 182\.4 lb\?/.test(await p.textContent("form[data-form=log] .pf-err")), "182.4 kg against 184.2 lb: 'Did you mean 182.4 lb?' first");
    await p.click("form[data-form=log] button[type=submit]"); await sleep(500);
    const l = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]"));
    ok(l.some((e) => e.date === day(1) && e.weight === 182.4 && e.unit === "kg"), "saved as typed: 182.4 kg on " + day(1));
    // past rows: a partly filled row is named, every value stays; fixed, the toast counts what was saved
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    await p.click("[data-unit=lb]"); await sleep(300);
    const rows = p.locator("form[data-form=past] .wt-pastrow");
    await rows.nth(0).locator("input[type=date]").fill(day(5)); await rows.nth(0).locator("input").nth(1).fill("185.1");
    await rows.nth(1).locator("input").nth(1).fill("185.6");                                 // a weight with no date
    await p.click("form[data-form=past] button[type=submit]"); await sleep(400);
    const pe = (await p.textContent("form[data-form=past] .pf-err")).trim();
    ok(pe === "Row 2: pick a date on or before today and a weight between 44 and 1,499 lb.", "past rows, row 2 without a date: '" + pe + "'");
    ok((await rows.nth(0).locator("input").nth(1).inputValue()) === "185.1" && (await rows.nth(1).locator("input").nth(1).inputValue()) === "185.6", "past rows: every typed value stays");
    await p.click("[data-act=addrow]"); await sleep(300);
    ok((await rows.nth(0).locator("input[type=date]").inputValue()) === day(5) && (await rows.nth(1).locator("input").nth(1).inputValue()) === "185.6" && await rows.count() === 4, "Add another row keeps the typed rows");
    await rows.nth(1).locator("input[type=date]").fill(day(6)); await p.click("form[data-form=past] button[type=submit]"); await sleep(600);
    const toast = (await p.textContent(".bm-toast")).trim();
    ok(toast === "2 weigh-ins saved.", "past rows fixed: the toast gives the number saved ('" + toast + "')");
    ok(!m.errors.length, "local forms: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  // ---------- builder B: the sheet across midnight, plausibility, decimal commas, ranges, the edit-date hint ----------
  const SH = "dialog.mb-sheet[open]";
  const posts = (m) => m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log");
  const postBody = (m, i) => { const x = posts(m)[i == null ? posts(m).length - 1 : i]; try { const d = JSON.parse(x.body); return Array.isArray(d) ? d[0] : d; } catch (e) { return null; } };
  const sheetErr = async (p) => ((await p.locator(SH + " .mb-err:not([hidden])").count()) ? (await p.textContent(SH + " .mb-err")).trim() : "");
  const typeW = async (p, sel, s) => { await p.fill(sel, ""); await p.locator(sel).pressSequentially(s); };
  const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]"));
  const flat = (lb) => () => { const w = []; for (let k = 20; k >= 1; k--) w.push({ id: "f" + k, user_id: "U", logged_on: day(k), weight: lb, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const s = SEEDS.empty(); s.weight_log = w; return s; };
  const openFirst = async (p) => { await p.click(".mb-logfirst[data-act=sheet]"); await p.waitForSelector(SH + " form"); await sleep(450); };

  console.log("6. The weigh-in sheet across midnight");
  await step(async () => {
    // a new weigh-in: the sheet opened at 23:58, saved after midnight with the date untouched -> the new day
    const m = await member(b, { seed: "notToday", tokenTtl: TTL, reduced: true }); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const before = JSON.stringify(rowsFor(m.db, day(1)));
    await openFirst(p);
    ok((await p.inputValue(SH + " input[name=date]")) === YESTERDAY, "sheet opened at 23:58 on " + YESTERDAY);
    await crossMidnight(m);
    await p.locator(SH + " input[name=date]").focus();
    ok((await p.getAttribute(SH + " input[name=date]", "max")) === TOMORROW, "after midnight, focusing the date resets its latest day to the new today (" + TOMORROW + ")");
    await typeW(p, SH + " input[name=w]", "204.6"); await p.click(SH + " button[type=submit]"); await sleep(1400);
    const t = rowsFor(m.db, TOMORROW), y = rowsFor(m.db, YESTERDAY);
    ok(t.length === 1 && +t[0].weight === 204.6 && !y.length, "submitted after midnight: saved under the new day " + TOMORROW + " (" + JSON.stringify(posts(m).map((x) => JSON.parse(x.body)).flat().map((r) => r.logged_on)) + ")");
    ok(JSON.stringify(rowsFor(m.db, day(1))) === before, "the day before is unchanged");
    ok(!m.errors.length, "sheet across midnight: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a date picked on purpose keeps its day, and an edit-mode sheet keeps its day (yesterday's row is replaced, not moved)
    const m = await member(b, { seed: "notToday", tokenTtl: TTL, reduced: true }); const p = m.page;
    await m.clock(lateTonight());
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    await p.click(".mb-btn[data-act=sheet]"); await p.waitForSelector(SH + " form"); await sleep(450);
    await p.fill(SH + " input[name=date]", YESTERDAY);        // picked (the same day, but on purpose)
    await crossMidnight(m);
    await typeW(p, SH + " input[name=w]", "204.2"); await p.click(SH + " button[type=submit]"); await sleep(1400);
    ok(rowsFor(m.db, YESTERDAY).length === 1 && +rowsFor(m.db, YESTERDAY)[0].weight === 204.2 && !rowsFor(m.db, TOMORROW).length, "a date picked before midnight keeps its day after it");
    const d1 = day(1), want = +(+rowsFor(m.db, d1)[0].weight + 0.4).toFixed(1);
    await p.locator(`.mb-pen[data-date="${d1}"]`).click(); await p.waitForSelector(SH + " form"); await sleep(450);
    await crossMidnight(m);
    await typeW(p, SH + " input[name=w]", want.toFixed(1)); await p.click(SH + " button[type=submit]"); await sleep(1400);
    ok(rowsFor(m.db, d1).length === 1 && +rowsFor(m.db, d1)[0].weight === want && !rowsFor(m.db, TOMORROW).filter((r) => +r.weight === want).length, "an edit-mode sheet keeps its date across midnight (" + d1 + ")");
    ok(!m.errors.length, "picked date and edit across midnight: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("7. Plausibility: far from the trend, or a likely lb/kg mix-up, asks first");
  await step(async () => {
    const m = await member(b, { seed: flat(200), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await openFirst(p);
    await typeW(p, SH + " input[name=w]", "220"); await p.click(SH + " button[type=submit]"); await sleep(500);
    const e1 = await sheetErr(p);
    ok(/^That.s 20\.0 lb above your trend \(200\.0 lb\)\. Save anyway\?$/.test(e1), "220 lb on a flat 200 lb trend: '" + e1 + "'");
    ok((await p.getAttribute(SH + " .mb-err", "role")) === "alert" && (await p.textContent(SH + " button[type=submit]")).trim() === "Save anyway" && !posts(m).length, "the prompt is an alert, the button says 'Save anyway', nothing was sent");
    await typeW(p, SH + " input[name=w]", "221");
    ok(!(await sheetErr(p)) && (await p.textContent(SH + " button[type=submit]")).trim() === "Save weigh-in", "changing the value clears the prompt");
    await typeW(p, SH + " input[name=w]", "220"); await p.click(SH + " button[type=submit]"); await sleep(400);
    ok(!posts(m).length && /Save anyway/.test(await p.textContent(SH + " button[type=submit]")), "220 again: asked again, still nothing sent");
    await p.click(SH + " button[type=submit]"); await sleep(1300);
    ok(posts(m).length === 1 && +postBody(m).weight === 220 && postBody(m).unit === "lb", "the second tap sends 220 lb (" + JSON.stringify(postBody(m)) + ")");
    ok(!m.errors.length, "plausibility (sheet, jump): no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a unit mix-up: 90.7 typed in lb against a 200 lb (90.7 kg) trend
    const m = await member(b, { seed: flat(200), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await openFirst(p);
    await typeW(p, SH + " input[name=w]", "90.7"); await p.click(SH + " button[type=submit]"); await sleep(500);
    const e2 = await sheetErr(p), ub = p.locator(SH + " .mb-useu:not([hidden]) button");
    ok(e2 === "Did you mean 90.7 kg?" && await ub.count() === 1 && (await ub.textContent()).trim() === "Use kg" && !posts(m).length, "90.7 lb: 'Did you mean 90.7 kg?' with a 'Use kg' button, nothing sent ('" + e2 + "')");
    await ub.click(); await sleep(200);
    ok((await p.inputValue(SH + " input[name=w]")) === "90.7" && (await p.textContent(SH + " .mb-u")).trim() === "kg" && (await p.getAttribute(SH + " [data-u=kg]", "aria-pressed")) === "true" && !(await sheetErr(p)), "Use kg: the unit label is kg, the number stays 90.7, the prompt is gone");
    await p.click(SH + " button[type=submit]"); await sleep(1300);
    ok(posts(m).length === 1 && +postBody(m).weight === 90.7 && postBody(m).unit === "kg", "saving after Use kg sends 90.7 kg (" + JSON.stringify(postBody(m)) + ")");
    ok(!m.errors.length, "plausibility (sheet): no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // the same in the local log form (signed out): localStorage instead of a POST
    const local = []; for (let k = 15; k >= 1; k--) local.push(lw(k, 200));
    const m = await member(b, { signedIn: false, local, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await openLocalLog(p);
    const err = async () => ((await p.locator("form[data-form=log] .pf-err:not([hidden])").count()) ? (await p.textContent("form[data-form=log] .pf-err")).trim() : "");
    const btn = "form[data-form=log] button[type=submit]";
    await typeW(p, "#wt-weight", "220"); await p.click(btn); await sleep(400);
    ok(/^That.s 20\.0 lb above your trend \(200\.0 lb\)\. Save anyway\?$/.test(await err()) && (await p.textContent(btn)).trim() === "Save anyway" && !(await stored(p)).some((e) => e.date === day(0)), "local form, 220 lb: the prompt, 'Save anyway', nothing stored ('" + (await err()) + "')");
    await p.click(btn); await sleep(500);
    ok((await stored(p)).some((e) => e.date === day(0) && e.weight === 220 && e.unit === "lb"), "local form: the second tap stores 220 lb");
    await openLocalLog(p);
    await p.fill("#wt-date", day(0));
    await typeW(p, "#wt-weight", "90.7"); await p.click(btn); await sleep(400);
    const ub = p.locator("form[data-form=log] .wt-useu:not([hidden]) button");
    ok((await err()) === "Did you mean 90.7 kg?" && await ub.count() === 1 && (await ub.textContent()).trim() === "Use kg", "local form, 90.7 lb: 'Did you mean 90.7 kg?' with 'Use kg' ('" + (await err()) + "')");
    await typeW(p, "#wt-notetext", "new scale");
    await ub.click(); await sleep(300);
    ok((await p.inputValue("#wt-weight")) === "90.7" && (await p.getAttribute("[data-unit=kg]", "aria-pressed")) === "true" && (await p.inputValue("#wt-notetext")) === "new scale" && !(await err()), "Use kg: kg selected, 90.7 and the note stay, the prompt is gone");
    await p.click(btn); await sleep(500);
    const t = (await stored(p)).find((e) => e.date === day(0));
    ok(t && t.weight === 90.7 && t.unit === "kg", "local form: saved as 90.7 kg (" + JSON.stringify(t) + ")");
    // the import preview flags a row far from the trend
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    await p.click("[data-unit=lb]"); await sleep(300);
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    await p.fill("#wt-paste", day(30) + ", 300\n" + day(31) + ", 200.4"); await p.click("[data-act=parse]"); await sleep(400);
    const cells = await p.$$eval(".wt-preview .wt-table tr", (rs) => rs.map((r) => r.textContent));
    ok(cells.length === 2 && cells.filter((c) => /check/.test(c)).length === 1 && cells.some((c) => /300\.0 lb/.test(c) && /check/.test(c)), "import preview: the 300 lb row is marked 'check', the 200.4 lb row isn't (" + JSON.stringify(cells) + ")");
    ok(!m.errors.length, "plausibility (local): no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  for (const locale of [null, "de-DE"]) {
    const tag = locale ? " (locale de-DE)" : " (default locale)";
    console.log("8. Decimal comma" + tag);
    await step(async () => {
      const m = await member(b, Object.assign({ seed: "empty", reduced: true }, locale ? { locale } : {})); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      await openFirst(p);
      await p.locator(SH + " input[name=w]").fill(""); await p.locator(SH + " input[name=w]").pressSequentially("80,5");
      ok((await p.inputValue(SH + " input[name=w]")) === "80,5", "sheet: '80,5' stays as typed" + tag);
      await p.click(SH + " button[type=submit]"); await sleep(1300);
      ok(posts(m).length === 1 && postBody(m).weight === 80.5, "sheet, first weigh-in '80,5': POST weight 80.5" + tag + " (" + JSON.stringify(postBody(m)) + ")");
      await m.ctx.close();
    });
    await step(async () => {
      // '805' on an empty log is a valid first weigh-in and is sent as is: a dropped comma would be saved, so commas must parse
      const m = await member(b, Object.assign({ seed: "empty", reduced: true }, locale ? { locale } : {})); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      await openFirst(p);
      await typeW(p, SH + " input[name=w]", "805"); await p.click(SH + " button[type=submit]"); await sleep(1300);
      ok(posts(m).length === 1 && postBody(m).weight === 805 && postBody(m).unit === "lb", "empty log, '805' lb: POST 805 with no prompt" + tag);
      await m.ctx.close();
    });
    await step(async () => {
      // the local log form and past rows (one kg weigh-in on this device, so 80,5 kg is near it and no prompt applies)
      const m = await member(b, Object.assign({ signedIn: false, local: [{ date: day(3), weight: 80.2, unit: "kg", note: "", tags: [], edited: new Date().toISOString() }], reduced: true }, locale ? { locale } : {})); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
      await openLocalLog(p);
      await typeW(p, "#wt-weight", "80,5"); await p.click("form[data-form=log] button[type=submit]"); await sleep(500);
      const t = (await stored(p)).find((e) => e.date === day(0));
      ok(t && t.weight === 80.5 && t.unit === "kg", "local form '80,5': stored 80.5" + tag + " (" + JSON.stringify(t) + ")");
      await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
      const row = p.locator("form[data-form=past] .wt-pastrow").first();
      await row.locator("input[type=date]").fill(day(5)); await row.locator("input").nth(1).pressSequentially("80,5");
      await p.click("form[data-form=past] button[type=submit]"); await sleep(500);
      const r = (await stored(p)).find((e) => e.date === day(5));
      ok(r && r.weight === 80.5, "past rows '80,5': stored 80.5" + tag + " (" + JSON.stringify(r) + ")");
      await m.ctx.close();
    });
    await step(async () => {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, locale ? { locale } : {})); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
      await typeW(p, "#wt-target", "75,5"); await typeW(p, "#wt-step", "2,5"); await p.click("form[data-form=goal] button[type=submit]"); await sleep(1200);
      const pr = m.db.profiles[0];
      ok(pr.weight_goal === 75.5 && pr.milestone_step === 2.5, "goal target '75,5' and step '2,5': weight_goal 75.5, milestone_step 2.5" + tag + " (" + pr.weight_goal + ", " + pr.milestone_step + ")");
      ok(!m.errors.length, "decimal comma: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    });
  }

  console.log("9. The one weight rule in the sheet, and the database's refusals in words");
  await step(async () => {
    const m = await member(b, { seed: "empty", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await openFirst(p);
    await typeW(p, SH + " input[name=w]", "1499.96"); await p.click(SH + " button[type=submit]"); await sleep(500);
    ok((await sheetErr(p)) === "Enter a weight between 44 and 1,499 lb." && (await p.getAttribute(SH + " input[name=w]", "aria-invalid")) === "true" && (await p.getAttribute(SH + " input[name=w]", "aria-describedby")) === "mb-logerr" && !posts(m).length, "1499.96 lb: the lb range words, aria-invalid, described by the message, no POST");
    await p.click(SH + " [data-u=kg]"); await typeW(p, SH + " input[name=w]", "19,9"); await p.click(SH + " button[type=submit]"); await sleep(400);
    ok((await sheetErr(p)) === "Enter a weight between 20 and 700 kg." && !posts(m).length, "19,9 kg: the kg range words, no POST");
    await p.click(SH + " [data-u=lb]"); await typeW(p, SH + " input[name=w]", "44.0"); await p.click(SH + " button[type=submit]"); await sleep(1300);
    ok(posts(m).length === 1 && postBody(m).weight === 44 && postBody(m).unit === "lb", "44.0 lb on an empty log: POST 44");
    await m.ctx.close();
  });
  for (const [body, want, label] of [
    [{ code: "23514", message: "violates check constraint", details: null, hint: null }, "That weight or date can’t be saved. Check it and try again.", "400 23514"],
    [{ code: "23514", message: "future", details: null, hint: "logged_on_future" }, "That date is in the future. Pick today or earlier.", "400 hint logged_on_future"]]) {
    await step(async () => {
      const m = await member(b, { seed: "empty", reduced: true, failNext: { "weight_log:POST": { count: 1, status: 400, body } } }); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      await openFirst(p); await typeW(p, SH + " input[name=w]", "180"); await p.click(SH + " button[type=submit]"); await sleep(1200);
      ok((await sheetErr(p)) === want, "forced " + label + ": '" + (await sheetErr(p)) + "'");
      await m.ctx.close();
    });
  }

  console.log("10. Edit mode, another date: the hint, and Delete bound to the entry");
  await step(async () => {
    // established: day(4) has no weigh-in (the seed skips it); day(3) and day(5) have one
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    const d3 = day(3), d4 = day(4), d5 = day(5), lab = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", Object.assign({ month: "short", day: "numeric" }, iso.slice(0, 4) === day(0).slice(0, 4) ? {} : { year: "numeric" }));
    ok(!rowsFor(m.db, d4).length && rowsFor(m.db, d3).length === 1 && rowsFor(m.db, d5).length === 1, "seed: " + d4 + " empty, " + d3 + " and " + d5 + " logged");
    await p.locator(`.mb-pen[data-date="${d3}"]`).click(); await p.waitForSelector(SH + " form"); await sleep(450);
    await p.fill(SH + " input[name=date]", d4); await sleep(200);
    const foot = (await p.textContent(SH + " .mb-upd")).trim();
    ok(foot === "This adds a new entry for " + lab(d4) + ". Your " + lab(d3) + " entry stays.", "edit " + d3 + ", pick empty " + d4 + ": '" + foot + "'");
    ok(!(await p.locator(SH + " [data-act=del]").isVisible()), "Delete entry is hidden for a date with no entry");
    await p.fill(SH + " input[name=date]", d5); await sleep(200);
    ok(/This updates your existing entry for/.test(await p.textContent(SH + " .mb-upd")) && await p.locator(SH + " [data-act=del]").isVisible(), "pick " + d5 + " (logged): the update line and Delete are back");
    await p.click(SH + " [data-act=del]"); await p.click(SH + " [data-act=del]"); await sleep(1200);
    ok(!rowsFor(m.db, d5).length && rowsFor(m.db, d3).length === 1, "Delete removes " + d5 + "'s entry (the picked date's own), " + d3 + " stays");
    ok(/Entry deleted/.test(await p.textContent("body")), "and says 'Entry deleted.'");
    // back on d3: pick an empty date, then the opened date again: Delete deletes the opened entry
    await sleep(3500);
    await p.locator(`.mb-pen[data-date="${d3}"]`).click(); await p.waitForSelector(SH + " form"); await sleep(450);
    await p.fill(SH + " input[name=date]", d4); await sleep(150); await p.fill(SH + " input[name=date]", d3); await sleep(150);
    ok(await p.locator(SH + " [data-act=del]").isVisible(), "back on the opened date: Delete is shown");
    await p.click(SH + " [data-act=del]"); await p.click(SH + " [data-act=del]"); await sleep(1200);
    ok(!rowsFor(m.db, d3).length && !rowsFor(m.db, d4).length, "Delete removes the opened entry " + d3);
    // edit, pick an empty date and save: a new entry, the opened one stays
    const d2 = day(2), w2 = rowsFor(m.db, d2)[0].weight;
    await p.locator(`.mb-pen[data-date="${d2}"]`).click(); await p.waitForSelector(SH + " form"); await sleep(450);
    await p.fill(SH + " input[name=date]", d4); await sleep(150);
    ok(/Save weigh-in/.test(await p.textContent(SH + " button[type=submit]")), "the button says Save weigh-in for the new date");
    await p.click(SH + " button[type=submit]"); await sleep(1300);
    ok(rowsFor(m.db, d4).length === 1 && rowsFor(m.db, d2).length === 1 && rowsFor(m.db, d2)[0].weight === w2, "saved a new entry for " + d4 + "; " + d2 + " unchanged");
    ok(!m.errors.length, "edit-date hint: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // no 'Entry deleted.' for an entry that isn't there (it went away in another tab after the sheet opened)
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    const d3 = day(3);
    await p.locator(`.mb-pen[data-date="${d3}"]`).click(); await p.waitForSelector(SH + " form"); await sleep(450);
    await p.evaluate((d) => { const S = window.BMWeightStore; S.entries = S.entries.filter((e) => e.date !== d); }, d3);
    await p.click(SH + " [data-act=del]"); await p.click(SH + " [data-act=del]"); await sleep(1200);
    ok(!/Entry deleted/.test(await p.textContent("body")) && !m.log.some((x) => x.m === "DELETE"), "a Delete with no entry behind it: no 'Entry deleted.' and no DELETE sent");
    await m.ctx.close();
  });

  console.log("11. Predictions from the last weigh-in (W3): a 5-day gap, values and dates against the model; chart summaries");
  // a steady -2 lb/week series, one weigh-in a day, the last one 5 days ago (rate ready, not stale)
  const TR = require("../assets/js/trend.js"), LBK = TR.KG_PER_LB, GAP = 5;
  const gapRows = () => { const r = []; for (let k = 40; k >= GAP; k--) r.push({ id: "g" + k, user_id: "U", logged_on: day(k), weight: +(200 + 2 * (k - GAP) / 7).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() }); return r; };
  const model = TR.compute(gapRows().map((r) => ({ date: r.logged_on, kg: r.weight * LBK })), { today: day(0) });
  const trendLb = model.trend / LBK, perDayLb = model.weeklyRate / 7 / LBK;
  const gapSeed = (goal) => () => { const s = SEEDS.empty(); s.weight_log = gapRows(); if (goal) Object.assign(s.profiles[0], goal); return s; };
  const num = (t) => parseFloat(String(t).replace(/[^0-9.\-]/g, ""));
  const lab = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", Object.assign({ month: "short", day: "numeric" }, iso.slice(0, 4) === day(0).slice(0, 4) ? {} : { year: "numeric" }));
  const pageLab = (p, iso) => p.evaluate((d) => window.BMProfile.day(new Date(d + "T12:00:00"), false), iso);   // the page's dayLabel
  const isoPlus = (iso, k) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + k); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const predRows = (p) => p.$$eval(".wt-predlist li", (li) => li.map((x) => ({ name: (x.querySelector("span") || x).firstChild.textContent.trim(), v: (x.querySelector("span b") || {}).textContent || "",
    when: x.querySelector(".wt-predwhen") ? x.querySelector(".wt-predwhen").firstChild.textContent.trim() : null, date: x.querySelector(".wt-predwhen small") ? x.querySelector(".wt-predwhen small").textContent.trim() : null })));
  ok(model.daysSince === GAP && !model.stale && model.weeklyRate != null && Math.abs(model.weeklyRate / LBK + 2) < 0.3, "the 5-day-gap seed: daysSince 5, not stale, about -2 lb/week (" + (model.weeklyRate / LBK).toFixed(2) + ")");
  await step(async () => {
    const m = await member(b, { seed: gapSeed(null), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const rows = await predRows(p), r7 = rows.find((r) => r.name === "In 7 days"), r30 = rows.find((r) => r.name === "In 30 days");
    const w7 = trendLb + perDayLb * (GAP + 7), w30 = trendLb + perDayLb * (GAP + 30);
    ok(r7 && Math.abs(num(r7.v) - w7) < 0.051, "no goal: 'In 7 days' = trend + perDay × (5 + 7) = " + w7.toFixed(2) + " (shown " + (r7 && r7.v) + ")");
    ok(r30 && Math.abs(num(r30.v) - w30) < 0.051, "no goal: 'In 30 days' = trend + perDay × (5 + 30) = " + w30.toFixed(2) + " (shown " + (r30 && r30.v) + ")");
    const chips = await p.$$eval("#wt-proj .wc-chipw", (e) => e.map((x) => x.textContent.trim()));
    ok(r7 && chips[0] === r7.v.trim() && r30 && chips[1] === r30.v.trim(), "the chart's 7d and 30d chips say the list's values (" + JSON.stringify(chips) + ")");
    // the drawn projection runs through the 7d and 30d marks (it starts at the model's value today)
    const onLine = await p.evaluate(() => {
      const l = document.querySelector("#wt-proj .wc-proj"), ms = [...document.querySelectorAll("#wt-proj circle.wc-mark")];
      if (!l || ms.length < 2) return null;
      const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((a) => +l.getAttribute(a));
      return ms.slice(0, 2).map((c) => { const cx = +c.getAttribute("cx"), cy = +c.getAttribute("cy"); return Math.abs(y1 + (y2 - y1) * (cx - x1) / (x2 - x1) - cy); });
    });
    ok(onLine && onLine.every((d) => d < 0.5), "the 7d and 30d marks sit on the drawn projection (off by " + JSON.stringify(onLine && onLine.map((d) => +d.toFixed(2))) + " px)");
    // the summaries: unit, first and last trend values, direction, latest weigh-in
    const tl = await p.getAttribute("#wt-chart svg", "aria-label"), real = model.days.filter((d) => !d.held).slice(-30);
    const f = (real[0].filtered / LBK).toFixed(1), t = (model.trend / LBK).toFixed(1), dn = (Math.round(+t * 10) - Math.round(+f * 10)) / 10;
    ok(dn < 0 && tl === "Weight trend, last 30 days: " + f + " to " + t + " lb, down " + Math.abs(dn).toFixed(1) + " lb. Latest weigh-in " + (model.latest.kg / LBK).toFixed(1) + " lb on " + lab(model.lastDate) + ".", "member Weight tab: the trend chart's label ('" + tl + "')");
    const pl = await p.getAttribute("#wt-proj svg", "aria-label");
    ok(r7 && r30 && pl === "At −" + Math.abs(model.weeklyRate / LBK).toFixed(1) + " lb a week: " + r7.v.trim() + " in 7 days, " + r30.v.trim() + " in 30 days.", "member Weight tab: the predictions chart's label ('" + pl + "')");
    ok(!m.errors.length, "5-day gap, no goal: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a lose goal 6 lb below the trend, started 6 lb above it: milestones every 2.5 lb, the goal row shown
    const target = Math.round((trendLb - 6) * 10) / 10, start = Math.round((trendLb + 6) * 10) / 10;
    const m = await member(b, { seed: gapSeed({ goal_mode: "lose", weight_goal: target, goal_start: start, milestone_step: null }), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const rows = await predRows(p), goal = rows.find((r) => r.name === "Your goal"), mdays = Math.round((target - trendLb) / perDayLb), gl = await pageLab(p, isoPlus(model.lastDate, mdays));
    ok(goal && goal.date === gl, "lose goal: the goal's date = last weigh-in + round((target − trend) / perDay) = " + gl + " (shown " + (goal && goal.date) + "; rows " + JSON.stringify(rows) + ")");
    ok(goal && goal.when === (mdays - GAP) + " days", "lose goal: its 'N days' = that minus 5 = " + (mdays - GAP) + " (shown " + (goal && goal.when) + ")");
    // the next milestone (trend − 1, crossed by the model before today) has no row: never 0 or negative days
    ok(!rows.some((r) => r.name === "Next milestone"), "lose goal: the milestone the model passed before today has no row (" + JSON.stringify(rows) + ")");
    const head = await p.textContent(".wt-predhead").catch(() => "");
    const wantHead = await p.evaluate(([v, d]) => { const C = window.BM_WEIGHT_COPY; return C.predictHead(v, C.howLong(d)); }, [goal ? goal.v.trim() : "", mdays - GAP]);
    ok(head === wantHead, "lose goal: the headline counts the same days ('" + head + "', want '" + wantHead + "')");
    await m.ctx.close();
  });
  await step(async () => {
    // milestones every 4 lb from 0.5 lb above the trend: the next one (3.5 lb below the trend) is ahead of today
    const target = Math.round((trendLb - 12) * 10) / 10, start = Math.round((trendLb + 0.5) * 10) / 10;
    const m = await member(b, { seed: gapSeed({ goal_mode: "lose", weight_goal: target, goal_start: start, milestone_step: 4 }), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const rows = await predRows(p), next = rows.find((r) => r.name === "Next milestone"), nd = Math.round((start - 4 - trendLb) / perDayLb);
    const nl = await pageLab(p, isoPlus(model.lastDate, nd));
    ok(next && Math.abs(num(next.v) - (start - 4)) < 0.01 && next.when === (nd - GAP) + " days" && next.date === nl, "next milestone " + (start - 4).toFixed(1) + ": " + (nd - GAP) + " days, " + nl + " (shown " + JSON.stringify(next) + ")");
    await m.ctx.close();
  });
  await step(async () => {
    // the model crossed the target before today (0.5 lb below the trend, about 2 days after the last weigh-in)
    const target = Math.round((trendLb - 0.5) * 10) / 10;
    const m = await member(b, { seed: gapSeed({ goal_mode: "lose", weight_goal: target, goal_start: Math.round((trendLb + 6) * 10) / 10, milestone_step: null }), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const rows = await predRows(p), bad = rows.filter((r) => r.when != null && !(parseInt(r.when, 10) >= 1));
    const head = await p.locator(".wt-predhead").count() ? await p.textContent(".wt-predhead") : "";
    ok(!bad.length && !/\bin (0|-\d+|−\d+) days?\b/.test(head), "target 0.5 lb below the trend: no row (or headline) with 0 or negative days (" + JSON.stringify(rows) + ", '" + head + "')");
    ok(!m.errors.length, "crossing before today: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // the landing: the example's label says it is an example, with the unit, both ends and the direction
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const l = await p.getAttribute("#wt-chart svg", "aria-label"), now = num(await p.textContent(".wt-statrow .wt-st b"));
    const g = /^Example\b.*Weight trend, last (\d+) days: ([\d.,]+) to ([\d.,]+) lb, (down|up) ([\d.]+) lb\. Latest weigh-in [\d.,]+ lb on \w{3} \d{1,2}\.$/.exec(l || "");
    ok(g && Math.abs(num(g[3]) - now) < 0.051 && Math.abs(Math.abs(num(g[3]) - num(g[2])) - num(g[5])) < 0.051 && (g[4] === "down") === (num(g[3]) < num(g[2])), "landing: the example chart's label ('" + l + "')");
    ok(!(await p.locator("#tracker a[href='#wt-logbook']").count()), "landing: no logbook to link to");
    await m.ctx.close();
  });
  await step(async () => {
    // signed out with weigh-ins on this device: the label, and 'See all weigh-ins' jumps to the logbook
    const loc = []; for (let k = 20; k >= 1; k--) loc.push(lw(k, +(190 - k * 0.2).toFixed(1)));
    const m = await member(b, { signedIn: false, local: loc, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const mm = TR.compute(loc.map((e) => ({ date: e.date, kg: e.weight * LBK })), { today: day(0) }), real = mm.days.filter((d) => !d.held);
    const f = (real[0].filtered / LBK).toFixed(1), t = (mm.trend / LBK).toFixed(1), dv = (Math.round(+t * 10) - Math.round(+f * 10)) / 10;
    const want = "Weight trend, last " + real.length + " days: " + f + " to " + t + " lb, " + (dv > 0 ? "up " : "down ") + Math.abs(dv).toFixed(1) + " lb. Latest weigh-in " + (mm.latest.kg / LBK).toFixed(1) + " lb on " + lab(mm.lastDate) + ".";
    const l = await p.getAttribute("#wt-chart svg", "aria-label");
    ok(l === want, "local view: the trend chart's label ('" + l + "', want '" + want + "')");
    const a = p.locator(".wt-trend a[href='#wt-logbook']");
    ok(await a.count() === 1 && (await a.textContent()).trim() === "See all weigh-ins" && await p.locator("#wt-logbook.wt-logbook").count() === 1, "local view: 'See all weigh-ins' next to the chart, pointing at the logbook");
    await a.click(); await sleep(600);
    const top = await p.evaluate(() => document.querySelector("#wt-logbook").getBoundingClientRect().top);
    ok(Math.abs(top) < 60 && /#wt-logbook$/.test(p.url()), "local view: the link jumps to the logbook (top " + Math.round(top) + " px)");
    ok(!m.errors.length, "local view: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("12. The charts end at the last weigh-in (W3, pending A3e): stale data, and the projection from a 5-day gap");
  await step(async () => {
    // 30 weigh-ins, the last one 60 days ago (as members.browser.js section 10), motion on
    const rows = []; for (let i = 0; i < 30; i++) rows.push({ id: "s" + i, user_id: "U", logged_on: day(89 - i), weight: +(210 - 2.1 * i / 7).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const seed = () => ({ profiles: [SEEDS.established().profiles[0]], saved_results: [], weight_log: rows.map((r) => Object.assign({}, r)) });
    const m = await member(b, { seed }); const p = m.page, lastIn = day(60);
    const lastPt = (sel) => p.$eval(sel, (e) => { const a = JSON.parse(e.getAttribute("data-pts")); return a[a.length - 1][0]; }).catch((e) => "none: " + e.message.split("\n")[0]);
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(3200);
    const w = await lastPt("#mb-wchart path[data-pts]");
    ok(w === lastIn, "stale 60 days: the Weight chart's last data-pts date is the last weigh-in " + lastIn + " (" + w + ")");
    ok(/Your last weigh-in was 60 days ago\./.test(await p.textContent("#mb-wchart")), "stale 60 days: 'Your last weigh-in was 60 days ago.' under the chart");
    ok(!(await p.locator("#wt-proj, #wt-proj .wc-proj").count()), "stale 60 days: no projection");
    await p.click(".mb-tab[href='/profile/']"); await sleep(3200);
    const pr = await lastPt("#mb-wcard .mb-spark path[data-pts]");
    ok(pr === lastIn, "stale 60 days: the Profile sparkline ends on the same date (" + pr + ")");
    await p.click(".mb-tab[href='/trending-weight-tracker/']"); await sleep(2600);
    await p.click(".mb-tab[href='/profile/']"); await sleep(2600);
    ok(!m.errors.length, "stale 60 days: Weight → Profile → Weight → Profile with motion on, no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { seed: gapSeed(null), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const g = await p.evaluate(() => {
      const svg = document.querySelector("#wt-proj svg"), pts = JSON.parse(svg.querySelector("path[data-pts]").getAttribute("data-pts"));
      const line = svg.querySelector(".wc-proj"), today = [...svg.querySelectorAll("text")].find((t) => t.textContent === "Today");
      const mk = [...svg.querySelectorAll("circle.wc-mark")].map((c) => [+c.getAttribute("cx"), +c.getAttribute("cy")]);
      return { last: pts[pts.length - 1], todayX: today ? +today.getAttribute("x") : null, proj: JSON.parse(line.getAttribute("data-proj")),
        l: ["x1", "y1", "x2", "y2"].map((k) => +line.getAttribute(k)), mk };
    });
    ok(g.last[0] === model.lastDate, "5-day gap: the predictions chart's last data-pts date is the last weigh-in " + model.lastDate + " (" + g.last[0] + ")");
    ok(g.todayX != null && g.todayX > g.last[1] + 1, "5-day gap: the 'Today' tick (x " + g.todayX + ") is right of the last weigh-in's point (x " + g.last[1] + ")");
    // the drawn line, read back from data-proj and interpolated by day number, against the list
    const dn = (iso) => TR.dayNum(iso), [[d0, v0], [d1, v1]] = g.proj, at = (iso) => v0 + (v1 - v0) * (dn(iso) - dn(d0)) / (dn(d1) - dn(d0));
    ok(d0 === model.lastDate && d1 === isoPlus(day(0), 30), "5-day gap: data-proj runs from the last weigh-in to today + 30 (" + JSON.stringify(g.proj) + ")");
    const rows = await predRows(p), r7 = rows.find((r) => r.name === "In 7 days"), r30 = rows.find((r) => r.name === "In 30 days");
    const l7 = at(isoPlus(day(0), 7)), l30 = at(isoPlus(day(0), 30));
    ok(r7 && Math.abs(num(r7.v) - l7) <= 0.1, "5-day gap: 'In 7 days' (" + (r7 && r7.v) + ") is on the drawn line at today + 7 (" + l7.toFixed(2) + ")");
    ok(r30 && Math.abs(num(r30.v) - l30) <= 0.1, "5-day gap: 'In 30 days' (" + (r30 && r30.v) + ") is on the drawn line at today + 30 (" + l30.toFixed(2) + ")");
    const chip7 = await p.$eval("#wt-proj .wc-chip .wc-chipw", (e) => e.textContent.trim()).catch(() => "");
    ok(r7 && chip7 === r7.v.trim(), "5-day gap: the 7d chip says the 'In 7 days' value (" + chip7 + ")");
    const [x1, y1, x2, y2] = g.l, c = g.mk[0], yAt = c ? y1 + (y2 - y1) * (c[0] - x1) / (x2 - x1) : NaN;
    ok(c && Math.abs(yAt - c[1]) < 0.5, "5-day gap: the 7d circle.wc-mark lies on the drawn line (|" + (yAt - (c ? c[1] : 0)).toFixed(2) + "| px)");
    ok(/Your last weigh-in was 5 days ago\./.test(await p.textContent("#mb-wchart")), "5-day gap: 'Your last weigh-in was 5 days ago.' under the trend chart");
    ok(!m.errors.length, "5-day gap chart: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("13. Without an account (W6): try it on this device, two tabs, the storage warning");
  const RISK = "Saved on this device only. Browsers can clear it (Safari after 7 days without a visit). Sign in to keep it, or export a CSV.";
  const weightLogHits = (m) => m.log.filter((x) => /weight_log/.test(x.path || "")).length;
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    const note = (await p.textContent(".wt-ctanote").catch(() => "")).trim();
    ok(note === "Free · Sign in to keep it on every device", "landing: the CTA note is 'Free · Sign in to keep it on every device' ('" + note + "')");
    ok(!/account required/i.test(note) && !/google/i.test(note), "landing: the CTA note says neither 'account required' nor 'Google'");
    const tl = p.locator(".wt-ctabox [data-act=try-local]");
    ok(await tl.count() === 1 && (await tl.textContent()).trim() === "Or try it on this device first" && await tl.getAttribute("type") === "button",
      "landing: 'Or try it on this device first' is a button under the CTA");
    await tl.click(); await sleep(500);
    ok(!(await p.locator(".wt-ctabox, .wt-example").count()) && await p.locator("#wt-weight").count() === 1, "one tap: the open log card, no landing");
    ok(await p.evaluate(() => { const e = document.activeElement; return !!e && e.getAttribute("role") === "slider" && !!e.closest(".mb-ruler").querySelector("#wt-weight"); }), "the weight ruler has focus, so no keyboard comes up");
    await p.reload(); await sleep(2400);
    ok(await p.locator("#wt-weight").count() === 1 && !(await p.locator(".wt-ctabox").count()), "reload before saving: still the log card (kept for this tab)");
    await p.fill("#wt-weight", "200"); await p.click("form[data-form=log] button[type=submit]"); await sleep(700);
    const l = await stored(p);
    ok(l.length === 1 && l[0].weight === 200 && l[0].date === day(0), "save 200: localStorage bm.weighins has 1 entry (" + JSON.stringify(l.map((e) => [e.date, e.weight])) + ")");
    await p.reload(); await sleep(2400);
    ok(await p.locator(".wt-trend").count() === 1 && await p.locator(`.wt-daybtn[data-date="${day(0)}"]`).count() === 1, "reload: local mode shows the trend card and the entry");
    const risk = (await p.textContent(".wt-storage p").catch(() => "")).replace(/\s+/g, " ").trim();
    ok(risk === RISK, "the storage warning, word for word ('" + risk + "')");
    ok(!(await p.getByText("Saved on this device only.", { exact: true }).count()), "the old one-line 'Saved on this device only.' is gone");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }), p.click(".wt-storage [data-act=export]")]);
    const csv = require("fs").readFileSync(await dl.path(), "utf8");
    ok(/\.csv$/.test(dl.suggestedFilename()) && csv.split("\n")[1].startsWith(day(0) + ",200,lb"), "its 'export a CSV' link downloads the weigh-in (" + dl.suggestedFilename() + ": " + JSON.stringify(csv.split("\n")[1]) + ")");
    ok(await p.locator(".wt-storage [data-act=signin]").count() === 1, "and 'Sign in to keep it' is a button in the same sentence");
    ok(weightLogHits(m) === 0, "no request reached weight_log (" + weightLogHits(m) + ")");
    ok(!m.errors.length, "try it on this device: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // two tabs of one browser, both trying it on this device: B opens first, A saves day(1), then B saves day(0)
    const m = await member(b, { signedIn: false, reduced: true }); const pB = m.page, errs = [];
    await pB.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await pB.click("[data-act=try-local]"); await sleep(400);
    const pA = await m.ctx.newPage(); pA.on("pageerror", (e) => errs.push(e.message));
    await pA.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await pA.click("[data-act=try-local]"); await sleep(400);
    await pB.fill("#wt-weight", "199.4"); await pB.fill("#wt-notetext", "typed in B"); await pB.click("#wt-notetext");
    await pA.fill("#wt-date", day(1)); await pA.fill("#wt-weight", "201.2"); await pA.click("form[data-form=log] button[type=submit]"); await sleep(900);
    const bNow = await pB.evaluate(() => ({ w: document.querySelector("#wt-weight").value, n: document.querySelector("#wt-notetext").value, f: document.activeElement && document.activeElement.id }));
    ok(await pB.locator(`.wt-daybtn[data-date="${day(1)}"]`).count() === 1, "tab B shows tab A's weigh-in after the storage event");
    ok(bNow.w === "199.4" && bNow.n === "typed in B" && bNow.f === "wt-notetext", "tab B's typed weight and note survive the redraw, focus stays (" + JSON.stringify(bNow) + ")");
    await pB.click("form[data-form=log] button[type=submit]"); await sleep(900);
    const l = await stored(pB), dates = l.map((e) => e.date).sort();
    ok(dates.length === 2 && dates[0] === day(1) && dates[1] === day(0), "localStorage has both weigh-ins (" + JSON.stringify(l.map((e) => [e.date, e.weight])) + ")");
    ok(await pB.locator(`.wt-daybtn[data-date="${day(1)}"]`).count() === 1 && await pB.locator(`.wt-daybtn[data-date="${day(0)}"]`).count() === 1, "tab B shows both");
    await sleep(500);
    ok(await pA.locator(`.wt-daybtn[data-date="${day(0)}"]`).count() === 1, "and tab A shows tab B's weigh-in too");
    ok(weightLogHits(m) === 0, "two tabs: no request reached weight_log");
    ok(!m.errors.length && !errs.length, "two tabs: no page errors " + m.errors.concat(errs).join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // inside an app's browser: the app warning comes first, then the storage warning
    const m = await member(b, { signedIn: false, reduced: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0" }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await p.click("[data-act=try-local]"); await sleep(400);
    const order = await p.evaluate(() => [...document.querySelectorAll(".wt-inapp, .wt-storage, .wt-log")].map((e) => e.classList.contains("wt-inapp") ? "inapp" : e.classList.contains("wt-storage") ? "storage" : "log"));
    ok(order.join(",") === "inapp,storage,log", "in Instagram's browser: the app warning, then the storage warning, then the log card (" + order + ")");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.closest(".wt-inapp") && document.activeElement.dataset.si) === "copy", "focus is on the warning's Copy link (P1's sign-in box), not the weight field");
    ok(!m.errors.length, "in-app: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("14. The CSV export (W4): formula-like notes and tags are written as text; in an app's browser, Copy as text");
  const WI = require("../assets/js/weight-import.js");
  const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0";
  const COPY_INAPP = "Downloads don’t work inside Instagram or TikTok. Copy your weigh-ins as text, or open this page in Safari or Chrome to download a file.";
  const HEAD = (u) => "date,weight,unit,trend_" + (u || "lb") + ",note,tags";
  const readDl = async (dl) => dl ? Buffer.concat(await (await dl.createReadStream()).toArray()).toString("utf8") : "";
  const clip = (p) => p.evaluate(() => navigator.clipboard.readText()).catch((e) => "readText failed: " + e.message);
  const toastText = (p) => p.evaluate(() => { const t = document.querySelector(".bm-toast.on"); return t ? t.textContent : ""; });
  // clicks `sel`, and says whether a download began within 3 s
  async function noDownload(p, sel) {
    let got = false; const on = () => { got = true; }; p.on("download", on);
    await p.click(sel); await sleep(3000); p.off("download", on);
    return !got;
  }
  await step(async () => {
    const m = await member(b, { reduced: true, seed: () => {
      const s = SEEDS.established(), w = s.weight_log;
      w[w.length - 2].note = "=1+1"; w[w.length - 3].note = "+SUM(A1)"; w[w.length - 4].note = "@x"; w[w.length - 5].tags = ["-y"];
      w[w.length - 6].note = 'say "hi", =not a formula'; return s;
    } }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }).catch(() => null), p.click("[data-act=export]")]);
    const csv = await readDl(dl), rows = WI.splitRecords(csv, ",").filter((r) => r.some((c) => c !== ""));
    ok(rows.length === m.db.weight_log.length + 1 && rows[0].join(",") === HEAD(), "the logbook's export: the same header and one row per weigh-in (" + (rows.length - 1) + " of " + m.db.weight_log.length + ")");
    const data = rows.slice(1), cell = (re) => data.map((r) => r[4]).concat(data.map((r) => r[5])).find((c) => re.test(c)) || "";
    ok(cell(/=1\+1/) === "'=1+1" && cell(/SUM/) === "'+SUM(A1)" && cell(/@x/) === "'@x" && cell(/-y/) === "'-y",
      "the notes =1+1, +SUM(A1), @x and the tag -y are written with a leading apostrophe (" + JSON.stringify([cell(/=1\+1/), cell(/SUM/), cell(/@x/), cell(/-y/)]) + ")");
    ok(cell(/say/) === 'say "hi", =not a formula' && csv.includes('"say ""hi"", =not a formula"'), "a note with a quote and a comma is quoted, and reads back unchanged");
    const bad = data.reduce((a, r) => a.concat(r.filter((c) => /^[=+\-@]/.test(c))), []);
    ok(!bad.length, "no data cell starts with = + - or @" + (bad.length ? " (" + JSON.stringify(bad) + ")" : ""));
    ok(!m.errors.length, "CSV cells: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // Instagram's browser, signed in: Export opens the sheet; Copy as text puts the whole CSV on the clipboard
    const m = await member(b, { seed: "established", reduced: true, ua: IG }); const p = m.page;
    await m.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: m.BASE });
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    ok(await noDownload(p, "[data-act=export]"), "Instagram: Export starts no download within 3 s");
    const sh = p.locator("dialog.mb-sheet[open].wt-exportsheet");
    ok(await sh.count() === 1 && (await sh.locator(".mb-body").textContent()).trim() === COPY_INAPP, "it opens the in-app export sheet, word for word");
    ok(await sh.locator("[data-act=copy-csv]").textContent() === "Copy as text" && await sh.locator("[data-act=copy]").textContent() === "Copy link", "the sheet has 'Copy as text' (primary) and 'Copy link'");
    await sh.locator("[data-act=copy-csv]").click(); await sleep(700);
    const n = m.db.weight_log.length, text = await clip(p), lines = text.replace(/\n$/, "").split("\n");
    ok(lines[0] === HEAD() && lines.length === n + 1 && lines.slice(1).every((l) => /^\d{4}-\d{2}-\d{2},/.test(l)), "Copy as text: the clipboard holds the header and " + n + " rows (" + (lines.length - 1) + ")");
    ok(await toastText(p) === "Copied " + n + " weigh-ins.", "the toast says 'Copied " + n + " weigh-ins.' ('" + await toastText(p) + "')");
    await sleep(700);
    ok(!(await p.locator("dialog.mb-sheet[open]").count()), "and the sheet closes");
    ok(!m.errors.length, "in-app export: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  // The hidden-textarea copy, under three clipboards. Headless Chromium shares one clipboard between contexts, so each
  // check first writes a sentinel with the real writeText (kept as window.__realWrite before it is replaced) and the
  // result must replace it. execCommand is wrapped to record where the textarea sits when it copies, and can be made
  // to fail.
  //   mode "refused":  writeText rejects, execCommand works
  //   mode "missing":  no writeText at all, execCommand works (the copy runs inside the click)
  //   mode "fails":    writeText rejects and execCommand copies nothing
  const SENTINEL = "SENTINEL-" + Date.now();
  async function textareaCopy(mode) {
    const m = await member(b, { seed: "established", reduced: true, ua: IG }); const p = m.page;
    await m.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: m.BASE });
    await m.ctx.addInitScript((mode) => {
      try {
        const real = Clipboard.prototype.writeText;
        window.__realWrite = (t) => real.call(navigator.clipboard, t);
        if (mode === "missing") Object.defineProperty(Clipboard.prototype, "writeText", { configurable: true, value: undefined });
        else Object.defineProperty(Clipboard.prototype, "writeText", { configurable: true, value: () => Promise.reject(new Error("blocked")) });
        const exec = Document.prototype.execCommand; window.__copies = [];
        Document.prototype.execCommand = function (cmd) {
          if (cmd !== "copy") return exec.apply(this, arguments);
          const a = document.activeElement;
          window.__copies.push({ tag: a && a.tagName, inDialog: !!(a && a.closest && a.closest("dialog.mb-sheet[open]")), len: a && a.value ? a.value.length : 0 });
          return mode === "fails" ? false : exec.apply(this, arguments);
        };
      } catch (e) {}
    }, mode);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    await p.evaluate((s) => window.__realWrite(s), SENTINEL);
    const before = await clip(p);
    await p.click("[data-act=export]"); await sleep(500);
    await p.click("dialog.mb-sheet[open] [data-act=copy-csv]"); await sleep(700);
    const r = { m, p, before, n: m.db.weight_log.length, text: await clip(p), copies: await p.evaluate(() => window.__copies) };
    r.lines = r.text.replace(/\n$/, "").split("\n");
    return r;
  }
  for (const mode of ["refused", "missing"]) {
    await step(async () => {
      const { m, p, before, n, text, lines, copies } = await textareaCopy(mode);
      const what = mode === "refused" ? "writeText refused" : "no writeText";
      ok(before === SENTINEL, what + ": the clipboard held the sentinel before the click ('" + before.slice(0, 30) + "')");
      ok(text !== SENTINEL && lines[0] === HEAD() && lines.length === n + 1, what + ": the textarea copy replaces it with the header and " + n + " rows (" + (lines.length - 1) + ")");
      ok(copies.length === 1 && copies[0].tag === "TEXTAREA" && copies[0].inDialog && copies[0].len === text.length,
        what + ": execCommand('copy') ran once, from a textarea inside the open sheet, holding the whole CSV (" + JSON.stringify(copies) + ")");
      ok(await toastText(p) === "Copied " + n + " weigh-ins." && !(await p.locator("dialog.mb-sheet[open] textarea").count()), what + ": the same toast, and no textarea is left behind");
      if (mode === "missing") {
        // element.click() runs the listeners before it returns, and no promise callback can run until this script ends,
        // so a copy counted right after it was made inside the click itself (where Safari still counts the tap)
        await sleep(700); await p.click("[data-act=export]"); await sleep(500);
        const now = await p.evaluate(() => { const k = window.__copies.length; document.querySelector("dialog.mb-sheet[open] [data-act=copy-csv]").click(); return window.__copies.length - k; });
        ok(now === 1, "no writeText: the textarea copy runs inside the click itself, not after a promise (" + now + " copy before the click returned)");
      }
      ok(!m.errors.length, what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    });
  }
  await step(async () => {
    // both ways refused: an alert under the button, focus back on it, the sheet stays open, the clipboard untouched
    const { m, p, text, copies } = await textareaCopy("fails");
    const st = await p.evaluate(() => {
      const sh = document.querySelector("dialog.mb-sheet[open].wt-exportsheet"), btn = sh && sh.querySelector("[data-act=copy-csv]");
      const er = sh && sh.querySelector(".mb-err");
      return { open: !!sh, err: er ? er.textContent : null, role: er && er.getAttribute("role"), after: !!(btn && btn.nextElementSibling === er),
        focus: document.activeElement && document.activeElement.dataset.act, disabled: btn ? btn.disabled : null, want: window.BM_WEIGHT_COPY.copyFailed,
        textarea: sh ? sh.querySelectorAll("textarea").length : -1, n: sh ? sh.querySelectorAll(".mb-err").length : -1 };
    });
    ok(copies.length === 1, "copy fails: the textarea copy was tried (" + JSON.stringify(copies) + ")");
    ok(st.open && st.err === st.want && st.role === "alert" && st.after, "copy fails: the sheet stays open with .mb-err[role=alert] '" + st.want + "' right after the button (" + JSON.stringify(st) + ")");
    ok(st.focus === "copy-csv" && st.disabled === false, "copy fails: focus is back on 'Copy as text', which can be pressed again");
    ok(text === SENTINEL && await toastText(p) === "" && st.textarea === 0, "copy fails: no toast, the clipboard is untouched, no textarea left behind");
    await p.click("dialog.mb-sheet[open] [data-act=copy-csv]"); await sleep(700);
    ok(await p.locator("dialog.mb-sheet[open] .mb-err[role=alert]").count() === 1, "a second failed try still shows one alert, not two");
    ok(!m.errors.length, "copy fails: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // the Skip confirmation's 'Export them first' (W7), in Instagram's browser: the same sheet, this device's weigh-ins
    const local = [lw(3, 210), Object.assign(lw(2, 209.5), { note: "=2+2" })];
    const m = await member(b, { seed: "empty", local, reduced: true, ua: IG }); const p = m.page;
    await m.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: m.BASE });
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click("[data-act=local-skip]"); await sleep(500);
    ok(await noDownload(p, "[data-act=local-export]"), "Instagram, Export them first: no download within 3 s");
    ok(await p.locator("dialog.mb-sheet[open].wt-exportsheet").count() === 1, "it opens the in-app export sheet");
    await p.click("dialog.mb-sheet[open] [data-act=copy-csv]"); await sleep(700);
    const lines = (await clip(p)).replace(/\n$/, "").split("\n");
    ok(lines[0] === HEAD() && lines.length === 3 && lines[1].startsWith(day(3) + ",210,lb") && lines[2].includes(",'=2+2,"), "Copy as text: the header and this device's 2 weigh-ins, the formula-like note as text (" + JSON.stringify(lines) + ")");
    ok(await toastText(p) === "Copied 2 weigh-ins.", "the toast says 'Copied 2 weigh-ins.'");
    ok((await stored(p)).length === 2 && !m.db.weight_log.length, "the weigh-ins stay on this device, nothing uploaded");
    ok(!m.errors.length, "in-app Export them first: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("15. Nothing personal outside a ph-no-capture region (W10): the Profile → Weight grow, the help and log sheets");
  // every text node outside #tracker that shows a weight (182.4 lb, 80 kg) or the display name, and every filled
  // field there, that has no ph-no-capture ancestor
  const exposed = (p) => p.evaluate(() => {
    const out = [], seen = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement, t = n.nodeValue.replace(/\s+/g, " ").trim();
      if (!el || !t || el.closest("script, style, template, noscript, #tracker")) continue;
      if (!/\d+(\.\d)? ?(lb|kg)/.test(t) && !/Alex/.test(t)) continue;
      seen.push(t);
      if (!el.closest(".ph-no-capture")) out.push(t.slice(0, 40) + " <" + el.tagName.toLowerCase() + "." + [...el.classList].join(".") + ">");
    }
    // typed values too (the sheet's weight and note): any filled field outside #tracker
    document.querySelectorAll("input, textarea").forEach((f) => {
      if (f.closest("#tracker") || /^(hidden|button|submit|radio|checkbox|date)$/.test(f.type) || !f.value) return;
      seen.push(f.value);
      if (!f.closest(".ph-no-capture")) out.push("field " + (f.name || f.id) + "=" + f.value.slice(0, 20));
    });
    return { out, seen: seen.length, inGrow: !!document.querySelector(".mb-growlayer .mb-grow") };
  });
  await step(async () => {
    const m = await member(b, { seed: "established" }); const p = m.page;            // motion on
    await p.goto(m.BASE + "/profile/"); await sleep(2600);
    await p.click("#mb-wcard a.mb-wtop");                                            // the card's own link grows it (a tab bar trip doesn't: P11)
    await p.waitForSelector(".mb-growlayer .mb-grow", { state: "attached", timeout: 4000 }).catch(() => {});
    await sleep(300);
    const g = await exposed(p);
    ok(g.inGrow && g.seen > 0, "the snapshot is taken during the grow, with weights on screen (" + g.seen + " weight or name texts)");
    ok(!g.out.length, "Profile → Weight grow, ~300 ms in: every weight and name outside #tracker has a ph-no-capture ancestor" + (g.out.length ? " (" + g.out.slice(0, 4).join(" | ") + ")" : ""));
    ok(await p.evaluate(() => { const l = document.querySelector(".mb-growlayer"); return !!l && l.classList.contains("ph-no-capture"); }), "the grow layer has class ph-no-capture");
    await sleep(2500);
    ok(await p.locator("[data-act=help], .mb-help").count() === 0, "no '?' button beside the title (Tony, 30 Dec 2026)");
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(900);
    const s = await exposed(p);
    ok(s.seen > 0 && !s.out.length, "the log sheet open: every weight and name outside #tracker is in a ph-no-capture region (" + s.seen + " checked" + (s.out.length ? "; " + s.out.slice(0, 4).join(" | ") : "") + ")");
    ok(!m.errors.length, "grow and sheets: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // where analytics loads (a calculator): the recorded init config masks the grow layer and the sheets too
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(2500);
    const init = await p.evaluate(() => (window.__ph || []).find((c) => c[0] === "init") || null);
    const mask = init && init[2] && init[2].session_recording ? init[2].session_recording.maskTextSelector || "" : "";
    const parts = mask.split(",").map((x) => x.trim());
    ok(parts.includes(".mb-growlayer") && parts.includes(".mb-sheet") && parts.includes("#tracker"), "PostHog init: session_recording.maskTextSelector includes .mb-growlayer and .mb-sheet ('" + mask + "')");
    await m.ctx.close();
  });

  console.log("16. Names and error links (W11): the goal-mode, import-unit and date-order groups; aria-invalid and aria-describedby set on an error, cleared on input");
  // the field's error state: aria-invalid, and aria-describedby naming an element on the page that holds the message
  const errLink = (p, sel) => p.$eval(sel, (el) => { const id = el.getAttribute("aria-describedby"), t = id && document.getElementById(id);
    return { inv: el.getAttribute("aria-invalid"), id, text: t ? t.textContent.trim() : null }; });
  const groupName = (p, sel) => p.$eval(sel, (g) => g.getAttribute("aria-label") || (g.getAttribute("aria-labelledby") || "").split(/\s+/).map((i) => (document.getElementById(i) || {}).textContent || "").join(" ").trim());
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
    ok(await groupName(p, "form[data-form=goal] .seg[role=group]") === "I want to", "goal form: the mode group is named 'I want to'");
    await p.fill("#wt-target", "5"); await p.click("form[data-form=goal] button[type=submit]"); await sleep(400);
    let e = await errLink(p, "#wt-target");
    ok(e.inv === "true" && e.text && /between/.test(e.text), "goal form, 5 lb: #wt-target aria-invalid, described by the message (" + JSON.stringify(e) + ")");
    await p.locator("#wt-target").pressSequentially("1"); await sleep(100);
    e = await errLink(p, "#wt-target");
    ok(e.inv === null && e.id === null, "goal form: typing in the field clears aria-invalid and aria-describedby (" + JSON.stringify(e) + ")");
    // import: the unit group and, for dates that read both ways, the date-order group
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    await p.click("[data-act=past-toggle]"); await sleep(400);
    await p.fill("#wt-paste", "01/02/2026,180.2\n03/04/2026,181.0\n05/06/2026,179.8"); await p.click("[data-act=parse]"); await sleep(500);
    ok(await groupName(p, ".wt-preview .seg[role=group]:has([data-impunit])") === "These weights are in", "import preview: the unit group is named 'These weights are in'");
    ok(await groupName(p, ".wt-preview .seg[role=group]:has([data-order])") === "Date order", "import preview, ambiguous dates: the date-order group is named 'Date order'");
    ok(!m.errors.length, "goal and import names: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click(".mb-logfirst[data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(400);
    const W = "dialog.mb-sheet[open] input[name=w]";
    await p.fill(W, "5"); await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(300);
    let e = await errLink(p, W);
    ok(e.inv === "true" && e.id === "mb-logerr" && /between/.test(e.text || ""), "sheet, 5 lb: the weight field is aria-invalid and described by the message (" + JSON.stringify(e) + ")");
    await p.locator(W).pressSequentially("0"); await sleep(100);
    e = await errLink(p, W);
    ok(e.inv === null && e.id === null, "sheet: typing clears aria-invalid and aria-describedby (" + JSON.stringify(e) + ")");
    ok(!m.errors.length, "sheet error link: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, local: [lw(3, 184.2)], reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await openLocalLog(p);
    await p.fill("#wt-weight", "5"); await p.click("form[data-form=log] button[type=submit]"); await sleep(300);
    let e = await errLink(p, "#wt-weight");
    ok(e.inv === "true" && /between/.test(e.text || ""), "local log form, 5 lb: #wt-weight aria-invalid, described by the message (" + JSON.stringify(e) + ")");
    await p.locator("#wt-weight").pressSequentially("0"); await sleep(100);
    e = await errLink(p, "#wt-weight");
    ok(e.inv === null && e.id === null, "local log form: typing clears both (" + JSON.stringify(e) + ")");
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    const rows = p.locator("form[data-form=past] .wt-pastrow"), D1 = "form[data-form=past] .wt-pastrow:nth-child(1) input[type=date]";
    await rows.nth(0).locator("input").nth(1).fill("185.1");                                 // a weight with no date
    await p.click("form[data-form=past] button[type=submit]"); await sleep(300);
    e = await errLink(p, D1);
    ok(e.inv === "true" && /Row 1/.test(e.text || ""), "past rows, row 1 without a date: its date field is aria-invalid, described by 'Row 1: ...' (" + JSON.stringify(e) + ")");
    await p.fill(D1, day(5)); await sleep(100);
    e = await errLink(p, D1);
    ok(e.inv === null && e.id === null, "past rows: filling the date clears both (" + JSON.stringify(e) + ")");
    ok(!m.errors.length, "local error links: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("17. On-system colours on the Weight screens (W11, pending A3d): ink text, Lavender selected buttons, Haze edges >= 3:1");
  // computed colours as #rrggbb; contrast by WCAG relative luminance
  const hex = (c) => { const m = String(c).match(/[\d.]+/g); return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : c; };
  const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // every element matching sel: the computed property, as hex (a set, so one stray rule shows up)
  const cols = (p, sel, prop) => p.$$eval(sel, (els, pr) => [...new Set(els.map((e) => getComputedStyle(e)[pr]))], prop).then((l) => l.map(hex));
  const is = async (p, sel, prop, want, what) => { const got = await cols(p, sel, prop); ok(got.length > 0 && got.every((c) => c === want), what + ": " + sel + " " + prop + " " + want + " (" + (got.join(", ") || "none on the page") + ")"); };
  // the first opaque background behind an element (its own, then its ancestors')
  const bgOf = (p, sel) => p.$eval(sel, (e) => { for (let n = e.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(.*, 0\)$/.test(c) && c !== "transparent") return c; } return "rgb(255, 255, 255)"; }).then(hex);
  const edge = async (p, sel, what, prop = "borderTopColor") => { const [c] = await cols(p, sel, prop), bg = await bgOf(p, sel), r = c ? ratio(c, bg) : 0;
    ok(r >= 3, what + ": " + sel + " edge " + c + " on " + bg + " is " + r.toFixed(2) + ":1 (>= 3:1)"); };
  // a rule whose markup only some states draw (the plain landing's tag, an older CTA link, the chart's day marks):
  // the rule is checked on an element added for the check inside the tracker
  const probe = (p, html, sel, prop) => p.evaluate(([h, s, pr]) => { const d = document.createElement("div"); d.innerHTML = h; document.querySelector("#tracker").appendChild(d);
    const v = getComputedStyle(d.querySelector(s))[pr]; d.remove(); return v; }, [html, sel, prop]).then(hex);
  const DUSK = "#4d5170", INK = "#1d1b2e", LAV = "#bcb2f6";
  await step(async () => {
    const m = await member(b, { seed: predSeed, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    ok(await p.locator(".wt-predwhen").count() > 0, "predictions with dates on the member Weight tab");
    await is(p, ".wt-predwhen", "color", "#ffffff", "how long it takes, white on the night panel");
    await is(p, ".wt-predwhen small", "color", "#cfc8f5", "the dates, quiet lavender on the night panel");
    await is(p, ".wt-trend .wc-label", "fill", "#cfc8f5", "trend chart labels on the night panel");
    await is(p, ".wt-predict .wc-label", "fill", "#cfc8f5", "predictions chart labels on the night panel");
    await is(p, ".wc-chipday", "fill", "#cfc8f5", "the 7d / 30d chip days on the night panel");
    await is(p, "html.mb-on .wt-member .mb-wtcard .wt-st:first-child b", "color", "#ffffff", "the big Trend number, white on the night panel");
    ok(await probe(p, '<svg><text class="wp-label">Today</text></svg>', ".wp-label", "fill") === DUSK, "the projection chart's labels: .wp-label fill " + DUSK);
    await m.ctx.close();
  });
  await step(async () => {
    for (const [name, seed] of [["a reached goal (lose)", reachedSeed], ["maintain, inside the range", maintainSeed]]) {
      const m = await member(b, { seed, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
      await p.click("[data-act=goal-cancel]"); await sleep(500);
      await is(p, ".wt-goalbig.wt-toward", "color", INK, name + " (was #8c80dc)");
      await m.ctx.close();
    }
  });
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    await is(p, ".mb-book .mb-tr", "color", INK, "member logbook trend column (was #6e5eae)");
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(500);
    await edge(p, "dialog.mb-sheet[open] .mb-ruler", "the sheet's weight ruler", "backgroundColor");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await is(p, ".wt-head .wt-lede", "color", DUSK, "the line under the tool's name, as on every calculator");
    await is(p, ".wt-caption", "color", INK, "landing caption (was purple #8467d4)");
    await is(p, ".wt-example .wt-st:first-child b", "color", "#ffffff", "landing example's Trend number, white on the night panel");
    await is(p, ".wt-example .wc-label", "fill", "#cfc8f5", "landing chart labels on the night panel");
    const sel = ".wt-trend .wt-ranges button[aria-pressed='true']";
    await is(p, sel, "backgroundColor", "#bcb2f6", "selected range: a lavender tab on the night strip"); await is(p, sel, "color", INK, "selected range text (was white)");
    await is(p, ".wt-trend .wt-ranges button[aria-pressed='false']", "color", "#cfc8f5", "an unselected range");
    ok(await probe(p, '<p class="wt-extag">Example</p>', ".wt-extag", "color") === INK, "the plain landing's example tag: .wt-extag " + INK + " (was #8467d4)");
    ok(await probe(p, '<p class="wt-ctanote"><button class="pf-link">Sign in</button></p>', ".wt-ctanote .pf-link", "color") === INK, "the CTA note link: .wt-ctanote .pf-link " + INK + " (was #8467d4)");
    ok(await probe(p, '<p class="wt-toward">x</p>', ".wt-toward", "color") === INK, ".wt-toward text is ink (was #8c80dc)");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, local: local20(), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await is(p, ".wt-logbook .wt-trendcell", "color", DUSK, "local logbook trend cells (was #8467d4)");
    await openLocalLog(p);
    const u = ".wt-unitseg button[aria-pressed='true']";
    await is(p, u, "backgroundColor", LAV, "selected unit (was #a58ae0)"); await is(p, u, "color", INK, "selected unit text (was white)");
    await edge(p, ".wt-unitseg", "the unit toggle");
    await edge(p, ".wt-log .mb-ruler", "the weight ruler (round #wt-weight)", "backgroundColor");
    await m.ctx.close();
  });

  console.log("18. 48px targets on the Weight screens (W11, pending A3c): member and local mode, the sheet, the logbook, import, goals");
  // every visible control in the scope is at least 48x48. Skipped only: the two links inside the storage-warning sentence
  // (WCAG 2.5.8 inline exception) and the import's sr-only file input, whose label (.wt-file) is the target and is
  // measured on its own. Controls waiting on the Profile area's A3b/A3c CSS (tests/lib/pending.js) are listed, not failed.
  const { targets48, hitbox } = require("./lib/hitbox"), { PENDING_HIT, pendingTracker } = require("./lib/pending");
  // the local note's inline-sentence links: "Saved on this device only. Sign in to keep it." on the main line, or, with
  // A7 batch 3 (-pending-A7-b3), the storage warning's two links; "@storage" in an expected list stands for whichever is shown
  const INLINE = [".wt-where p .pf-link", ".wt-storage p .pf-link", "#wt-file"];
  const storageWant = (p) => p.evaluate(() => document.querySelector(".wt-storage")
    ? ["button.pf-link 'SIGN IN TO KEEP IT'", "button.pf-link 'EXPORT A CSV'"] : document.querySelector(".wt-where p .pf-link") ? ["button.pf-link 'SIGN IN TO KEEP IT.'"] : []);
  const expandWant = async (p, want) => { const out = []; for (const w of want) { if (w === "@storage") out.push(...(await storageWant(p))); else out.push(w); } return out; };
  // Two of Profile's entries are left out of the Weight sweeps, because what they match on the Weight screens is this
  // branch's own (A3c) and already 48px: the tracker's .pf-mini buttons (.tracker .pf-mini; the entry is for the history
  // sheet's Delete/Cancel) and the weigh-in sheet's only .mb-link, Delete entry (.mb-link--btn; the entry is for
  // Profile's sheets). A small one of those here is a Weight failure, and the entries would otherwise read as stale from
  // controls they were never meant for. pend18 counts sections 18 and 23 together; its stale check runs after 23.
  const WT_PENDING = PENDING_HIT.filter((e) => e.sel !== ".pf-mini" && e.sel !== "dialog.mb-sheet .mb-link");
  const pend18 = pendingTracker(ok, "weight");
  const sweep = async (p, what, inlineWant) => {
    const scope = (await p.$("dialog.mb-sheet[open]")) ? "dialog.mb-sheet[open]" : "#tracker";
    const r = pend18.note(await targets48(p, scope, { inlineExpected: INLINE, pending: WT_PENDING }));
    const skipped = r.boxes.filter((x) => x.inline).map((x) => x.name).sort();
    const want = await expandWant(p, inlineWant);
    ok(r.boxes.length > 0 && !r.small.length, what + ": every control in " + scope + " is 48x48 or more (" + r.boxes.length + " controls" + (r.small.length ? "; small: " + r.small.join(" | ") : "") + (r.pendingSmall.length ? "; pending elsewhere: " + r.pendingSmall.length : "") + ")");
    ok(JSON.stringify(skipped) === JSON.stringify(want.slice().sort()), what + ": the skipped list is exactly " + JSON.stringify(want) + " (" + JSON.stringify(skipped) + ")");
    ok(!r.overlaps.length, what + ": no two hit boxes overlap " + JSON.stringify(r.overlaps));
  };
  const box = async (p, sel, what, o = {}) => { const h = await p.$(sel); if (!h) return ok(false, what + ": " + sel + " is on the page");
    const x = await hitbox(p, h), w = o.h ? 47.5 : 47.5; ok(x.h >= 47.5 && (o.h || x.w >= w), what + ": " + sel + " " + x.w.toFixed(1) + "x" + x.h.toFixed(1) + (o.h ? " (48 tall)" : " (>= 48x48)")); };
  const FILE = ["input.sr-only ''"];
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await sweep(p, "member Weight tab", []);
    await box(p, "html.mb-on .wt-member .mb-wtcard .wt-ranges button[aria-pressed='false']", "a range button (was 44 tall)");
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(600);
    await sweep(p, "the edit sheet", []);
    await box(p, "dialog.mb-sheet[open] [data-act=del]", "Delete entry (was 31 tall)", { h: 1 });
    await p.keyboard.press("Escape"); await sleep(700);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    await sweep(p, "member logbook", []);
    await box(p, ".mb-pen", "the logbook pencil (was 40x32)");
    const rows = await p.$$eval(".mb-book tbody tr", (r) => r.map((x) => x.getBoundingClientRect().height));
    ok(rows.length > 5 && Math.min(...rows) >= 48, "logbook rows are at least 48 tall (shortest " + Math.min(...rows).toFixed(1) + ")");
    await box(p, ".mb-titlerow [data-act=export]", "Export CSV (was 31 tall)", { h: 1 });
    await box(p, ".mb-book [data-act=more]", "Show more (was 31 tall)", { h: 1 });
    await box(p, "[data-act=past-toggle]", "Import previous weigh-ins (was 31 tall)", { h: 1 });
    await p.click("[data-act=past-toggle]"); await sleep(400);
    await sweep(p, "member import open", FILE);
    await box(p, "label.wt-file", "Choose a file (the label of the sr-only input; was 36 tall)");
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
    ok(await p.locator("form[data-form=goal] .seg button:disabled").count() > 0, "goal form with the mode locked by the calorie goal: a disabled mode button");
    await sweep(p, "goal editing (locked mode)", []);
    await box(p, "form[data-form=goal] [data-act=goal-cancel]", "goal Cancel (.tracker .pf-mini, was 36 tall)");
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    await sweep(p, "goal card", []);
    ok(!m.errors.length, "member 48px sweeps: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { seed: "established", local: [lw(3, 184.2)], reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await box(p, "[data-act=local-skip]", "Skip (weigh-ins from this device)", { h: 1 });
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await sweep(p, "signed-out landing", []);
    await box(p, ".wt-example .wt-ranges button[aria-pressed='false']", "a landing range button (was 40 tall)");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, local: local20(), ua: IPHONE, reduced: true }); const p = m.page;
    await m.ctx.route("**/assets/js/weight-tracker.js", async (route) => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()).replace('HK_LINK = ""', 'HK_LINK = "https://www.icloud.com/shortcuts/test"') }); });
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const STORAGE = ["@storage"];
    ok(await p.locator(".wt-hkcard").count() === 1, "local mode on an iPhone with Apple Health on: the hk card is shown");
    await sweep(p, "local mode, 20 weigh-ins", STORAGE);
    // a <button> computes display inline-block whatever the CSS says, so the inline exception is keyed on the selector:
    // both storage links sit in the sentence's line box (one text line tall, text on both sides)
    ok(await p.evaluate(() => { const two = document.querySelector(".wt-storage"), l = [...document.querySelectorAll(two ? ".wt-storage p .pf-link" : ".wt-where p .pf-link")];
      return l.length === (two ? 2 : 1) && l.every((e) => e.getBoundingClientRect().height <= 24 && e.previousSibling && e.previousSibling.nodeType === 3 && e.previousSibling.textContent.trim()); }),
      "the local note's inline links sit inside its sentence (one line tall, text before each)");
    for (const [sel, what] of [[".wt-export [data-act=export]", "Export CSV"], [".wt-logbook [data-act=more]", "Show more"], ["[data-act=hk-sync]", "hk 'Already added the shortcut?'"], ["[data-act=hk-hide]", "hk 'Not now'"], [".wt-trend a.pf-link", "See all weigh-ins"]]) await box(p, sel, what + " (was 25 tall)", { h: 1 });
    await box(p, ".wt-logbook .wt-daybtn", "a logbook day button (was 44 tall)");
    await box(p, ".wt-trend .wt-ranges button[aria-pressed='false']", "a range button (was 40 tall)");
    await p.click(".wt-daybtn"); await sleep(400);
    await sweep(p, "local mode, a logbook row open", STORAGE);
    await box(p, ".wt-row.open + tr .pf-mini, .wt-ask .pf-mini", "the open row's Edit (.tracker .pf-mini)");
    await p.click("[data-act=log-open]"); await sleep(400);
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; }); await sleep(200);
    await sweep(p, "local mode, the log form open with past rows", STORAGE.concat(FILE));
    await box(p, ".wt-logclose", "Hide (was 25 tall)", { h: 1 });
    await box(p, ".wt-unitseg button[aria-pressed='false']", "the lb/kg toggle (was 32 tall)");
    await box(p, ".wt-log .wt-past summary", "'Past weigh-ins' (was 36 tall)", { h: 1 });
    await box(p, "form[data-form=past] [data-act=addrow]", "Add another row (was 36 tall)");
    ok(!m.errors.length, "local 48px sweeps: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  await step(async () => {
    // a day not yet logged: '+ Log today's weight' on the Weight tab (was 46 tall at phone widths)
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await box(p, ".wt-member .mb-logfirst", "'+ Log today's weight' (was 46 tall)");
    await m.ctx.close();
  });

  console.log("19. The pixel check before 'Goal reached' and 'inside your range' (W11, pending A3g)");
  // the glyph is the site's existing pixel check: the same data URI as day.css's selected-toggle check, not a new drawing
  const DAYCHECK = (require("fs").readFileSync(require("path").join(__dirname, "../assets/css/day.css"), "utf8").match(/::before \{[^}]*?url\("(data:image\/svg\+xml,[^"]*)"\)/) || [])[1];
  const checkAt = (p, sel) => p.$$eval(sel, (els) => els.map((e) => { const c = e.firstElementChild, cs = c && getComputedStyle(c);
    return { text: e.textContent.trim(), first: c && c.className, hidden: c && c.getAttribute("aria-hidden"), empty: c && c.textContent === "", bg: cs && cs.backgroundImage, w: c && c.getBoundingClientRect().width, r: cs && cs.borderRadius }; }));
  const checkOk = (c) => c.first === "wt-check" && c.hidden === "true" && c.empty && c.w >= 14 && !!DAYCHECK && c.bg.replace(/^url\("|"\)$/g, "") === DAYCHECK && c.r === "6px";   // DESIGN.md's badge radius, as day.css's check badge
  ok(!!DAYCHECK, "day.css's pixel check data URI was found");
  await step(async () => {
    for (const [name, seed, re, tab] of [["a reached goal (lose)", reachedSeed, /^You.ve reached your target\.$/, ".mb-msc h2.mb-k"], ["maintain, inside the range", maintainSeed, /^Your trend has been inside your range for \d+ days\.$/, ".mb-msc .mb-note"]]) {
      const m = await member(b, { seed, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      const t = await checkAt(p, tab);
      ok(t.length === 1 && checkOk(t[0]), name + ", Weight tab: the milestone card starts with the pixel check, aria-hidden (" + JSON.stringify(t.map((x) => [x.text, x.first, x.hidden])) + ")");
      await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
      await p.click("[data-act=goal-cancel]"); await sleep(500);
      const g = await checkAt(p, ".wt-goalbig.wt-toward");
      ok(g.length === 1 && checkOk(g[0]) && re.test(g[0].text), name + ", goal card: the pixel check before the unchanged words, aria-hidden, day.css's check (" + JSON.stringify(g.map((x) => [x.text, x.first, x.hidden, x.w])) + ")");
      await m.ctx.close();
    }
  });
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;   // on the way, not reached: no check
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    ok(await p.locator(".wt-check").count() === 0, "a goal not yet reached: no check mark");
    await m.ctx.close();
  });

  console.log("20. The focus ring without an account (W11, pending A3a): Tab through the landing and the browser-only tracker");
  // every element Tab reaches inside #tracker: outline >= 2px, Midnight Ink, >= 3:1 against the background behind it
  // its own colour maths (this section stands without section 17's helpers)
  const toHex = (c) => { const m = String(c).match(/[\d.]+/g); return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : c; };
  const L = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }, MIDNIGHT = "#1d1b2e";
  const tabWalk = async (p, what, max) => {
    await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
    const seen = [], bad = [];
    for (let i = 0; i < max; i++) {
      await p.keyboard.press("Tab");
      const f = await p.evaluate(() => { const e = document.activeElement; if (!e || !e.closest("#tracker") || e.matches("#wt-file")) return null;
        const cs = getComputedStyle(e); let bg = "rgb(255, 255, 255)";
        for (let n = e.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && c !== "transparent" && !/, 0\)$/.test(c)) { bg = c; break; } }
        return { name: e.tagName.toLowerCase() + " '" + (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().slice(0, 24) + "'", style: cs.outlineStyle, w: parseFloat(cs.outlineWidth), c: cs.outlineColor, bg, night: !!e.closest(".wt-trend, .mb-night") }; });
      if (!f) continue;
      seen.push(f.name);
      const c = toHex(f.c), r = cr(c, toHex(f.bg));
      if (f.style === "none" || f.w < 2 || c !== (f.night ? "#bcb2f6" : MIDNIGHT) || r < 3) bad.push(f.name + " " + f.style + " " + f.w + "px " + c + " on " + toHex(f.bg) + " " + r.toFixed(2) + ":1");
    }
    ok(seen.length >= 4 && !bad.length, what + ": " + seen.length + " focus stops in the tracker, each a >= 2px ring at >= 3:1, Midnight Ink, or lavender on a night panel" + (bad.length ? "; failing: " + bad.slice(0, 6).join(" | ") : ""));
  };
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await tabWalk(p, "signed-out landing", 14);
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, local: local20(), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click("[data-act=log-open]"); await sleep(400);
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; }); await sleep(200);
    await tabWalk(p, "browser-only tracker, log form open", 45);
    const ring = await p.evaluate(() => { const l = document.querySelector("label.wt-file"); document.querySelector("#wt-file").focus(); const cs = getComputedStyle(l); return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor]; });
    ok(ring[0] === "solid" && parseFloat(ring[1]) >= 3 && toHex(ring[2]) === MIDNIGHT, "the sr-only file input focused: its 'Choose a file' label shows the Midnight Ink ring (" + ring.join(" ") + ")")
    // the lb/kg segment clips what is outside it (overflow hidden): each button's whole ring must stay inside every
    // ancestor that clips, so the ring reads as a ring, not a dark bar between lb and kg
    for (const u of ["lb", "kg"]) {
      await p.keyboard.press("Tab"); await p.focus(`.wt-unitseg button[data-unit="${u}"]`); await sleep(50);
      const r = await p.evaluate((u) => {
        const e = document.querySelector(`.wt-unitseg button[data-unit="${u}"]`), cs = getComputedStyle(e), b = e.getBoundingClientRect();
        const w = parseFloat(cs.outlineWidth) || 0, o = parseFloat(cs.outlineOffset) || 0, out = w + o;
        const ring = { l: b.left - out, t: b.top - out, r: b.right + out, b: b.bottom + out }, clipped = [];
        for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const ac = getComputedStyle(a); if (ac.overflowX === "visible" && ac.overflowY === "visible") continue;
          const ab = a.getBoundingClientRect(), bl = parseFloat(ac.borderLeftWidth), bt = parseFloat(ac.borderTopWidth), br = parseFloat(ac.borderRightWidth), bb = parseFloat(ac.borderBottomWidth);
          if (ring.l < ab.left + bl - 0.5 || ring.t < ab.top + bt - 0.5 || ring.r > ab.right - br + 0.5 || ring.b > ab.bottom - bb + 0.5) clipped.push(a.className || a.tagName);
        }
        return { focused: document.activeElement === e && e.matches(":focus-visible"), style: cs.outlineStyle, w, colour: cs.outlineColor, clipped };
      }, u);
      ok(r.focused && r.style === "solid" && r.w >= 3 && toHex(r.colour) === MIDNIGHT && !r.clipped.length, "browser-only log form: the " + u + " button's Midnight Ink ring is whole, clipped by no ancestor (" + JSON.stringify(r) + ")");
    }

    await m.ctx.close();
  });


  console.log("21. The on-system text colour check itself (W11, tests/lib/colours.js): one page with good and bad colours");
  // the helper every colour sweep below leans on: it must catch each kind of off-system text, and pass the rest
  const { textColours } = require("./lib/colours");
  await step(async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    await p.setContent(`<!doctype html><body style="margin:0;background:#e7ebf8"><main style="background:#fff">
      <p style="color:#1d1b2e">ink</p><p style="color:#4d5170">dusk</p><p style="color:#6c7090">haze on white</p>
      <div style="background:#1d1b2e"><p style="color:#fff">white on ink</p></div><p class="mb-err" style="color:#c42b3c">an error</p>
      <p style="color:#8467d4" class="bad-purple">purple</p><div style="background:#ece6fa"><p style="color:#6c7090" class="bad-haze">haze on lavender</p></div>
      <p style="color:#c42b3c" class="bad-red">red, not an error</p><p style="color:#fff" class="bad-white">white on white</p>
      <p style="color:#1d1b2e;opacity:.5" class="bad-faded">faded ink</p><p style="color:#5d5a78" class="ok-recorded">recorded exception</p>
      <button disabled style="color:#a0a0b0">Gain</button><p hidden style="color:#f00">hidden</p><p style="color:#f00;display:none">gone</p>
      <svg width="200" height="40"><text x="0" y="20" style="fill:#4d5170">7D</text><text x="60" y="20" class="bad-svg" style="fill:#6d6787">30D</text></svg>
    </main><p style="color:#f00">outside the roots</p></body>`);
    const r = await textColours(p, { exceptions: [{ sel: ".ok-recorded", colours: ["#5d5a78"], why: "self-test" }] });
    const kinds = ["bad-purple", "bad-haze", "bad-red", "bad-white", "bad-faded", "bad-svg"];
    ok(r.checked === 13, "self-test: 13 visible text nodes checked inside main (hidden, display:none, disabled and outside-the-roots text left out) (" + r.checked + ")");
    ok(r.bad.length === kinds.length && kinds.every((k) => r.bad.some((x) => x.includes("." + k))), "self-test: exactly the six off-system texts fail: purple, Haze on lavender, red outside an error, white on white, faded ink, an off-system SVG fill (" + r.bad.join(" | ") + ")");
    ok(!r.bad.some((x) => /ok-recorded/.test(x)), "self-test: a recorded exception passes");
    ok(r.skipped.length === 1 && /button/.test(r.skipped[0]) && /Gain/.test(r.skipped[0]), "self-test: the disabled button is skipped and listed (" + JSON.stringify(r.skipped) + ")");
    await ctx.close();
  });

  console.log("22. Members-wide text colours (W11, pending A3f): Dusk Ink for the muted grey and the tab labels, Midnight Ink links, Flare Red Delete");
  // computed colours of the exact members.css selectors A3f changes, on the pages that draw them. A rule whose markup
  // the seeded pages don't draw is read from an element added for the check inside the same container.
  const hx = (c) => { const m = String(c).match(/[\d.]+/g); return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : c; };
  const A3F = { DUSK: "#4d5170", INK: "#1d1b2e", FLARE: "#c42b3c" };
  const colourIs = async (p, sel, want, what, prop = "color") => {
    const got = [...new Set(await p.$$eval(sel, (els, pr) => els.map((e) => getComputedStyle(e)[pr]), prop))].map(hx);
    ok(got.length > 0 && got.every((c) => c === want), what + ": " + sel + " " + want + " (" + (got.join(", ") || "none on the page") + ")");
  };
  const probeIn = (p, where, html, sel) => p.evaluate(([w, h, s]) => { const d = document.createElement("div"); d.innerHTML = h; document.querySelector(w).appendChild(d);
    const v = getComputedStyle(d.querySelector(s)).color; d.remove(); return v; }, [where, html, sel]).then(hx);
  const muted = (p, sel) => p.evaluate((s) => { const d = document.createElement("div"); d.className = s; document.body.appendChild(d);
    const v = getComputedStyle(d).getPropertyValue("--mb-muted").trim(); d.remove(); return v.toLowerCase(); }, sel);
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await colourIs(p, ".mb-tab:not([aria-current='page'])", A3F.DUSK, "tab labels (was #5b5875)");
    await colourIs(p, ".mb-tab[aria-current='page']", A3F.INK, "the current tab stays Midnight Ink");
    await colourIs(p, "html.mb-on .wt-member .mb-wtcard .wt-ranges button[aria-pressed='false']", "#cfc8f5", "unselected range buttons on the night strip");
    ok(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--mb-muted").trim().toLowerCase()) === A3F.DUSK, "html.mb-on --mb-muted is Dusk Ink (was #5d5a78)");
    for (const s of ["bm-save bm-beta", "mb-mytools", "mb-invite"]) ok(await muted(p, s) === A3F.DUSK, "." + s.replace(" ", ".") + " --mb-muted is Dusk Ink (was #5d5a78)");
    ok(await probeIn(p, "main", '<p class="mb-ok">Saved</p>', ".mb-ok") === A3F.INK, ".mb-ok text is Midnight Ink (was --mb-good #6e5eae)");
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(500);
    ok(await p.evaluate(() => getComputedStyle(document.querySelector("dialog.mb-sheet[open]")).getPropertyValue("--mb-muted").trim().toLowerCase()) === A3F.DUSK, "dialog.mb-sheet --mb-muted is Dusk Ink (was #5d5a78)");
    await colourIs(p, "dialog.mb-sheet[open] .mb-nl small, dialog.mb-sheet[open] p.mb-foot", A3F.DUSK, "the sheet's 'Optional' and footnote (was #5d5a78)");
    await colourIs(p, "dialog.mb-sheet[open] .mb-link.mb-danger", A3F.FLARE, "Delete entry (was #a3324a)");
    await p.keyboard.press("Escape"); await sleep(600);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    await colourIs(p, ".mb-link:not(.mb-danger)", A3F.INK, "logbook links: Export CSV, Show more, Import (was --mb-good #6e5eae)");
    ok((await p.$$eval(".mb-link:not(.mb-danger)", (l) => l.map((e) => getComputedStyle(e).textDecorationLine))).every((d) => /underline/.test(d)), ".mb-link keeps its underline");
    await colourIs(p, ".mb-book th", A3F.DUSK, "logbook column heads (--mb-muted, was #5d5a78)");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    await colourIs(p, ".mb-sechead a", A3F.INK, "Profile section links (.mb-sechead a, was #6e5eae)");
    await colourIs(p, ".pf-statlist .pf-plus", "#ffffff", "Your stats '+' (.pf-plus) on its dark panel (Tony, Dec 30)");
    ok(await probeIn(p, "main", '<a class="pf-gcol pf-gset" href="#"><span class="pf-gv pf-plus">+</span></a>', ".pf-gset .pf-plus") === A3F.INK, "a goal not yet set: its '+' is Midnight Ink (was #6e5eae)");
    await colourIs(p, ".pf-gk", "#cfc8f5", "Profile goal labels, on the night panel");
    ok(await probeIn(p, "main", '<a class="pf-gcol pf-gset" href="#"><span class="pf-gu">lb</span></a>', ".pf-gset .pf-gu") === A3F.INK, "a goal not yet set: .pf-gset .pf-gu is Midnight Ink (was #6e5eae)");
    await colourIs(p, ".mb-tab:not([aria-current='page'])", A3F.DUSK, "Profile: tab labels Dusk Ink");
    await p.goto(m.BASE + "/habits/"); await sleep(2800);
    await colourIs(p, ".mb-hbseg a:not([aria-current='page'])", A3F.DUSK, "Habits: the unselected Today / Progress segment (was #5d5a78)");
    const HB = [['<div class="mb-hbweek"><button class="mb-hbgo">x</button></div>', ".mb-hbweek .mb-hbgo"], ['<div class="mb-pctop"><p>Dec</p></div>', ".mb-pctop p"],
      ['<ul class="mb-pcdow"><li>M</li></ul>', ".mb-pcdow li"], ['<div class="mb-pc">3</div>', ".mb-pc"], ['<div class="mb-pclegend">Done</div>', ".mb-pclegend"],
      ['<div class="mb-pcounts"><span>days</span></div>', ".mb-pcounts span"], ['<div class="mb-hbnm"><small>daily</small></div>', ".mb-hbnm small"], ['<div class="mb-hbpreview"><span class="mb-k">Preview</span></div>', ".mb-hbpreview .mb-k"]];
    for (const [h, sel] of HB) ok(await probeIn(p, "main", h, sel) === A3F.DUSK, "Habits: " + sel + " is Dusk Ink (was #5d5a78)");
    ok(!m.errors.length, "Profile and Habits: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("23. Every Weight state at 390 and 360 (W11, pending A3c A3d A3f A3g): axe 0, on-system text colours, 48px targets");
  // one sweep per state: axe-core (WCAG 2.2 AA) finds nothing, every visible text is an allowed colour (tests/lib/colours.js),
  // and every control is 48x48 except the recorded inline-sentence links (section 18's INLINE) and controls waiting on the
  // Profile area's CSS (tests/lib/pending.js, reported as pending, never as passing).
  const { axe: axeRun } = require("./lib/axe");
  const AXE_EXCLUDE = [];   // A4: the @trainbloom handle is Midnight Ink now, so nothing is excluded
  // Delete entry in Flare Red is one of A3f's approved colours, a destructive action rather than an error message
  const COLOUR_EXC = [{ sel: ".mb-link.mb-danger", colours: ["#c42b3c"], why: "A3f: Delete in Flare Red" },
    { sel: ".mb-night", colours: ["#ffffff", "#e3defa", "#cfc8f5", "#ff9385"], why: "Next milestone and Predictions on the night panel (Tony, 2026-12-30 and 31): the calculators' dark result text (day.css); axe checks its contrast" },
    { sel: ".wt-trend", colours: ["#ffffff", "#cfc8f5", "#ff9385"], why: "the trend card is a night panel in every state (Tony, 1 Jan 2027)" },
    { sel: ".mb-ruler", colours: ["#fcfbff", "#c9c8e5", "#83e5f6", "#77779c"], why: "the weight ruler (Tony, Dec 2026): Where Do You Rank's night panel and its colours; its numbers fade towards the sides, and the weight itself is never faded" }];
  const STORAGE23 = ["@storage"];
  const hkRoute = (m) => m.ctx.route("**/assets/js/weight-tracker.js", async (route) => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()).replace('HK_LINK = ""', 'HK_LINK = "https://www.icloud.com/shortcuts/test"') }); });
  const STATES = [
    ["member Weight tab", { seed: "established" }, "/", null, []],
    ["the sheet, new weigh-in", { seed: "notToday" }, "/", async (p) => { await p.click(".mb-logfirst[data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(600); }, []],
    ["the sheet, editing", { seed: "established" }, "/", async (p) => { await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(600); }, []],
    ["the logbook", { seed: "established" }, "/?view=logbook", null, []],
    ["import open", { seed: "established" }, "/?view=logbook", async (p) => { await p.click("[data-act=past-toggle]"); await sleep(500); }, ["input.sr-only ''"]],
    ["goal editing, the mode locked", { seed: "established" }, "/?view=goal", async (p) => { ok(await p.locator("form[data-form=goal] .seg button:disabled").count() > 0, "goal editing: a disabled mode button (locked by the calorie goal)"); }, []],
    ["a reached goal (lose), Weight tab", { seed: reachedSeed }, "/", null, []],
    ["a reached goal (lose), goal card", { seed: reachedSeed }, "/?view=goal", async (p) => { await p.click("[data-act=goal-cancel]"); await sleep(500); }, []],
    ["maintain inside the range, Weight tab", { seed: maintainSeed }, "/", null, []],
    ["maintain inside the range, goal card", { seed: maintainSeed }, "/?view=goal", async (p) => { await p.click("[data-act=goal-cancel]"); await sleep(500); }, []],
    ["predictions with dates", { seed: predSeed }, "/", async (p) => { ok(await p.locator(".wt-predwhen").count() > 0 && await p.locator(".wc-chipday").count() > 0, "predictions with dates: .wt-predwhen and the chart chips are drawn"); }, []],
    ["the signed-out landing", { signedIn: false }, "/", null, []],
    ["local mode, 20 weigh-ins, log form open", { signedIn: false, local: local20(), ua: IPHONE, hk: true }, "/", async (p) => {
      ok(await p.locator(".wt-hkcard").count() === 1 && await p.locator(".wt-logbook [data-act=more]").count() === 1 && await p.locator(".wt-export [data-act=export]").count() === 1, "local mode: the hk card, Show more and Export CSV are on the page");
      await p.click("[data-act=log-open]"); await sleep(400); ok(await p.locator(".wt-logclose").isVisible(), "local mode: the log form is open with Hide"); }, STORAGE23.concat(["input.sr-only ''"])],
  ];
  for (const w of [390, 360]) {
    for (const [what, o, url, act, inlineWant] of STATES) {
      await step(async () => {
        const m = await member(b, Object.assign({ reduced: true, width: w, height: 844 }, o)); const p = m.page;
        if (o.hk) await hkRoute(m);
        await p.goto(m.BASE + "/trending-weight-tracker" + url); await sleep(2600);
        if (act) await act(p);
        const tag = what + " at " + w;
        const dlg = (await p.$("dialog.mb-sheet[open]")) ? "dialog.mb-sheet[open]" : null;
        const v = await axeRun(p, dlg ? ["main", dlg] : ["main"], { exclude: AXE_EXCLUDE });
        ok(!v.length, tag + ": axe finds no violations" + (v.length ? " " + JSON.stringify(v.map((x) => [x.id, x.targets.slice(0, 3)])) : ""));
        const c = await textColours(p, { exceptions: COLOUR_EXC });
        ok(c.checked > 5 && !c.bad.length, tag + ": every visible text is an on-system colour (" + c.checked + " checked" + (c.skipped.length ? "; disabled, skipped: " + c.skipped.join(", ") : "") + (c.bad.length ? "; off: " + c.bad.slice(0, 6).join(" | ") : "") + ")");
        const r = pend18.note(await targets48(p, dlg || "#tracker", { inlineExpected: INLINE, pending: WT_PENDING }));
        const skipped = r.boxes.filter((x) => x.inline).map((x) => x.name).sort();
        const want = await expandWant(p, inlineWant);
        ok(r.boxes.length > 0 && !r.small.length, tag + ": every control is 48x48 or more (" + r.boxes.length + " controls" + (r.small.length ? "; small: " + r.small.join(" | ") : "") + (r.pendingSmall.length ? "; waiting on the Profile area's CSS: " + r.pendingSmall.join(" | ") : "") + ")");
        ok(JSON.stringify(skipped) === JSON.stringify(want.slice().sort()), tag + ": the inline skipped list is exactly " + JSON.stringify(want) + " (" + JSON.stringify(skipped) + ")");
        ok(!m.errors.length, tag + ": no page errors " + m.errors.join("; "));
        await m.ctx.close();
      });
    }
  }
  // a PENDING entry whose every control on the Weight screens (sections 18 and 23) is 48x48 already holds: it comes off
  // tests/lib/pending.js in the change that lands its CSS
  await step(async () => { pend18.stale("Weight 48px sweeps (sections 18 and 23)"); });
  console.log("28. The footer's @trainbloom handle (A4): Midnight Ink, underlined on hover, and axe finds no contrast issue in it");
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    for (const path of ["/trending-weight-tracker/", "/", "/protein-calculator-1/"]) {
      await p.goto(m.BASE + path); await sleep(1800);
      const h = await p.$eval(".site-footer .by-ig", (e) => { const c = getComputedStyle(e); return { colour: c.color, deco: c.textDecorationLine }; }).catch(() => null);
      ok(h && h.colour === "rgb(29, 27, 46)" && h.deco === "none", path + ": the handle is Midnight Ink, not underlined at rest (" + JSON.stringify(h) + ")");
      await p.hover(".site-footer .by-ig"); await sleep(100);
      const hv = await p.$eval(".site-footer .by-ig", (e) => getComputedStyle(e).textDecorationLine).catch(() => null);
      ok(hv === "underline", path + ": hovering the handle underlines it (" + hv + ")");
      if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ content: require("fs").readFileSync(require.resolve("axe-core/axe.min.js"), "utf8") });
      const v = await p.evaluate(() => window.axe.run(document.querySelector(".site-footer .by-ig"), { runOnly: { type: "rule", values: ["color-contrast"] } }).then((r) => ({ v: r.violations.length, pass: r.passes.reduce((n, x) => n + x.nodes.length, 0) })));
      ok(v.v === 0 && v.pass > 0, path + ": axe color-contrast passes on the handle (" + JSON.stringify(v) + ")");
    }
    ok(!m.errors.length, "handle: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("24. The member focus ring on the Weight tab and in the sheet (W11, pending A3a): checked with the Profile area's ring rule");
  // On member views the ring comes from one members-wide rule owned by the Profile area (A3a), which waits on its own side
  // branch, so on this branch the Weight controls still show the browser's default there. The walk records those stops
  // (printed, as pending), then adds that rule exactly as it is written on claude/youthful-hopper-2u9hml-pending-A3a and walks
  // again: every stop must then show a >= 2px ring at >= 3:1 against what is behind it, so nothing on the Weight screens
  // (an outline: none, a clipped ring, a dark fill) is left for the Profile change to miss. Two rings that rule can't give
  // are this branch's own (members.css, A3a): the weight ruler, a night panel with a cyan ring (the rule leaves it out) and a date input, whose own fields take the focus.
  const PROFILE_A3A = 'html.mb-on body :is(a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])):not(.mb-ruler *):focus-visible { outline: 3px solid var(--mb-ink); outline-offset: 2px; }';
  const memberWalk = async (p, max) => {
    await p.evaluate(() => { const d = document.querySelector("dialog.mb-sheet[open]"); if (d) d.focus(); else { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); } });
    const stops = [];
    for (let i = 0; i < max; i++) {
      await p.keyboard.press("Tab");
      const f = await p.evaluate(() => { const e = document.activeElement; if (!e || !e.closest("#tracker, .mb-tabs, dialog.mb-sheet[open]") || e.matches("#wt-file")) return null;
        const step = e.closest(".mb-ruler"), t = e, cs = getComputedStyle(t);
        let bg = "rgb(255, 255, 255)";
        for (let n = t.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && c !== "transparent" && !/, 0\)$/.test(c)) { bg = c; break; } }
        const name = e.tagName.toLowerCase() + " '" + (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().slice(0, 24) + "'";
        return { name: name + (step ? " (on the weight ruler)" : ""), style: cs.outlineStyle, w: parseFloat(cs.outlineWidth), c: cs.outlineColor, bg }; });
      if (!f) continue;
      const c = toHex(f.c), r = cr(c, toHex(f.bg));
      stops.push({ name: f.name, style: f.style, w: f.w, c, bad: f.style === "none" || f.w < 2 || r < 3, desc: f.name + " " + f.style + " " + f.w + "px " + c + " on " + toHex(f.bg) + " " + r.toFixed(2) + ":1" });
    }
    return stops;
  };
  for (const [what, open] of [["member Weight tab", null], ["the open sheet", async (p) => { await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(600); }]]) {
    await step(async () => {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      if (open) await open(p);
      const before = await memberWalk(p, open ? 14 : 30), waiting = before.filter((s) => s.bad);
      // before Profile's rule: every stop without a qualifying ring must be one that rule is waiting to fix, i.e. still the
      // browser default (outline-style auto) or an old Starlight Lavender ring (the tab bar, the sheet's note; known gap 3). A Weight
      // control that hides its ring (outline: none) or draws an off-system one fails here, on this branch, whatever lands.
      // Once the A3a side branch is merged the count reads 0 of N.
      const waitingOn = (s) => s.style === "auto" || s.c === "#bcb2f6";   // the default, or an old Lavender ring (gap 3)
      ok(before.length >= (open ? 4 : 8) && waiting.every(waitingOn), what + ", before Profile's ring rule: " + waiting.length + " of " + before.length + " stops still on the browser default or an old 1.94:1 Lavender ring, pending A3a (claude/youthful-hopper-2u9hml-pending-A3a)" + (waiting.length ? ": " + waiting.map((s) => s.name + " " + s.style + " " + s.w + "px " + s.c).join(" | ") : "") + (waiting.every(waitingOn) ? "" : "; NOT waiting on A3a: " + waiting.filter((s) => !waitingOn(s)).map((s) => s.desc).join(" | ")));
      await p.addStyleTag({ content: PROFILE_A3A });
      const after = await memberWalk(p, open ? 14 : 30), bad = after.filter((s) => s.bad);
      ok(after.length >= (open ? 4 : 8) && !bad.length, what + ", with the Profile area's ring rule: " + after.length + " focus stops, each a >= 2px ring at >= 3:1" + (bad.length ? "; failing: " + bad.slice(0, 6).map((s) => s.desc).join(" | ") : ""));
      await m.ctx.close();
    });
  }
  console.log("25. Reflow at 640x450 (1280x900 at 200%) and 320x640 (W11, pending A3c A3d A3f A3g): no sideways scroll, no clipped text");
  const REFLOW_DIR = process.env.W11_REFLOW_DIR || "";
  // elements that cut their own text: overflow hidden or clip (or an ellipsis) with more content than width. sr-only
  // boxes (1px) are meant to be clipped and are left out.
  const clipped = (p) => p.evaluate(() => [...document.querySelectorAll("main *, dialog[open] *")].filter((e) => {
    const cs = getComputedStyle(e); if (e.clientWidth <= 1 || !e.textContent.trim() || !e.checkVisibility()) return false;
    const cuts = /hidden|clip/.test(cs.overflowX) || cs.textOverflow === "ellipsis";
    return cuts && e.scrollWidth > e.clientWidth + 1;
  }).map((e) => e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : "") + " '" + e.textContent.trim().slice(0, 30) + "' " + e.scrollWidth + ">" + e.clientWidth));
  const REFLOW = [
    ["Weight tab", "/", null],
    ["logbook", "/?view=logbook", null],
    ["open sheet", "/", async (p) => { await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(600); }],
    ["open import", "/?view=logbook", async (p) => { await p.click("[data-act=past-toggle]"); await sleep(500); }],
    ["goal editing", "/?view=goal", null],
    // signed out (W6): the landing, and the browser-only tracker with 20 weigh-ins and the log form and past rows open
    ["landing (signed out)", "/", null, { signedIn: false }],
    ["local mode, 20 weigh-ins, log form open", "/", async (p) => { await p.click("[data-act=log-open]"); await sleep(400);
      await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; }); await sleep(200);
      ok(await p.locator(".wt-logclose").isVisible() && await p.locator(".wt-logbook [data-act=more]").count() === 1, "reflow, local mode: the log form is open, Show more is on the page"); }, { signedIn: false, local: local20() }],
  ];
  for (const [w, h] of [[640, 450], [320, 640]]) {
    for (const [what, url, act, who] of REFLOW) {
      await step(async () => {
        const m = await member(b, Object.assign({ seed: "established", reduced: true, width: w, height: h, dpr: 1 }, who || {})); const p = m.page;
        await p.setViewportSize({ width: w, height: h });
        await p.goto(m.BASE + "/trending-weight-tracker" + url); await sleep(2600);
        if (act) await act(p);
        const tag = what + " at " + w + "x" + h;
        const sw = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        ok(sw[0] <= sw[1], tag + ": no sideways scroll (scrollWidth " + sw[0] + " <= " + sw[1] + ")");
        const cut = await clipped(p);
        ok(!cut.length, tag + ": no text cut off by its box" + (cut.length ? " (" + cut.slice(0, 5).join(" | ") + ")" : ""));
        if (REFLOW_DIR) { require("fs").mkdirSync(REFLOW_DIR, { recursive: true }); await p.screenshot({ path: require("path").join(REFLOW_DIR, what.replace(/\s+/g, "-") + "-" + w + "x" + h + ".png"), fullPage: true }); }
        await m.ctx.close();
      });
    }
  }
  console.log("26. The selected range is the site's white tab; the selected unit's edge is >= 3:1 against what is around it");
  // WCAG 1.4.11: what marks the selected button must stand out at >= 3:1 from the track or card behind it. Measured: the
  // selected button's visible edge (an inset box-shadow ring, else its border when it has one, else its fill) against
  // the first opaque background behind the button. Member Weight tab, the landing's example chart, the local unit toggle.
  const selEdge = (p, sel) => p.$eval(sel, (e) => {
    const cs = getComputedStyle(e), ring = (cs.boxShadow.match(/^(rgba?\([^)]*\)) 0px 0px 0px [\d.]+px inset$/) || [])[1];
    const edge = ring || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none" ? cs.borderTopColor : cs.backgroundColor);
    let bg = "rgb(255, 255, 255)";
    for (let n = e.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && c !== "transparent" && !/, 0\)$/.test(c)) { bg = c; break; } }
    return { edge, bg, fill: cs.backgroundColor, text: cs.color };
  });
  // its own colour maths, so this A3d section stands without section 20 (A3a)
  const hex26 = (c) => { const m = String(c).match(/[\d.]+/g); return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : c; };
  const lum26 = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const cr26 = (a, b) => { const x = lum26(a), y = lum26(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const selOk = async (p, sel, what) => {
    const x = await selEdge(p, sel), e = hex26(x.edge), g = hex26(x.bg), r = cr26(e, g);
    ok(r >= 3 && hex26(x.fill) === "#bcb2f6" && hex26(x.text) === "#1d1b2e", what + ": Starlight Lavender with Midnight Ink text, its edge " + e + " on " + g + " at " + r.toFixed(2) + ":1 (>= 3:1)");
  };
  // the range tabs are the site's tab strip (Tony, 2026-12-31: no black line round the chosen one), on a night
  // panel since Jan 2027: a lavender tab with a lip on a dark strip, no edge, and the rest flat in it
  const tabOk = async (p, scope, what) => {
    const x = await p.evaluate((s) => { const st = document.querySelector(s + " .wt-ranges"), on = st.querySelector("[aria-pressed=true]"), off = st.querySelector("[aria-pressed=false]"), c = getComputedStyle(on), o = getComputedStyle(off);
      return { strip: getComputedStyle(st).backgroundColor, fill: c.backgroundColor, text: c.color, border: c.borderTopWidth, lip: c.boxShadow, offFill: o.backgroundColor, offBorder: o.borderTopWidth, h: on.getBoundingClientRect().height, px: parseFloat(c.fontSize) }; }, scope);
    ok(hex26(x.strip) === "#2b2947" && hex26(x.fill) === "#bcb2f6" && hex26(x.text) === "#1d1b2e" && x.border === "0px" && x.offBorder === "0px" && /0px 2px 0px/.test(x.lip) && /, 0\)$/.test(x.offFill) && x.h >= 48 && x.px >= 18, what + ": a lavender tab on the night strip, no line round it (" + JSON.stringify(x) + ")");
  };
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await tabOk(p, ".mb-wtcard", "member Weight tab, the selected range");
    await p.click("html.mb-on .wt-member .mb-wtcard .wt-ranges button[aria-pressed='false']"); await sleep(400);
    await tabOk(p, ".mb-wtcard", "member Weight tab, another range picked");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, local: local20(), reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await tabOk(p, ".wt-trend", "local mode, the selected range");
    await openLocalLog(p);
    await selOk(p, ".wt-unitseg button[aria-pressed='true']", "local mode, the selected unit (was a Lavender fill beside white, 1.94:1)");
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { signedIn: false, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await tabOk(p, ".wt-example", "signed-out landing, the selected range");
    await m.ctx.close();
  });

  console.log("27. The Skip confirmation's remove button (W7): its look comes from a class, not an inline style");
  await step(async () => {
    const local = [{ date: day(3), weight: 210, unit: "lb", note: "", tags: [], edited: new Date().toISOString() }];
    const m = await member(b, { seed: "empty", local, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click("[data-act=local-skip]", { timeout: 3000 }).catch(() => {}); await sleep(500);
    const st = await p.$eval(".mb-import [data-act=local-remove]", (e) => { const c = getComputedStyle(e); return { inline: e.getAttribute("style"), cls: e.className, bg: c.backgroundColor, sh: c.boxShadow }; }).catch(() => null);
    ok(st && st.inline === null && /\bwt-btn-danger\b/.test(st.cls), "the remove button has no inline style and the class wt-btn-danger (" + JSON.stringify(st) + ")");
    ok(st && st.bg === "rgb(253, 236, 238)" && /rgb\(239, 179, 187\) 0px 4px 0px/.test(st.sh), "it keeps the soft error fill #fdecee and its #efb3bb lip (" + (st && st.bg) + ", " + (st && st.sh) + ")");
    if (process.env.SHOT_DIR) await p.locator(".mb-import").screenshot({ path: require("path").join(process.env.SHOT_DIR, "w7-skip-confirm-390.png") });
    ok(!m.errors.length, "Skip confirmation: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("29. The way into the Logbook looks tappable (Tony's iPhone test): a white list card with a chevron, a 48 px target");
  await step(async () => {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await p.waitForSelector(".mb-booklink"); await sleep(2400);
    await p.evaluate(() => scrollTo(0, 1e6)); await sleep(200);        // the last card on the page (Tony's order, 2026-12-30)
    const s = await p.evaluate(() => {
      const a = document.querySelector(".mb-booklink"), card = a.parentElement, c = getComputedStyle(card), r = a.getBoundingClientRect(), cr = card.getBoundingClientRect();
      return { cardCls: card.className, bg: c.backgroundColor, border: c.borderTopWidth + " " + c.borderTopStyle, radius: c.borderTopLeftRadius, lip: c.boxShadow,
        rowCls: a.className, chev: !!a.querySelector("svg.mb-chev"), name: a.textContent.trim(), href: a.getAttribute("href"), h: Math.round(r.height), w: Math.round(r.width),
        cardBottom: Math.round(cr.bottom), tabs: Math.round(document.querySelector(".mb-tabs").getBoundingClientRect().top) };
    });
    ok(/\bmb-list\b/.test(s.cardCls) && s.bg === "rgb(255, 255, 255)" && s.border === "1px solid" && s.radius === "17px" && /0px 4px 0px/.test(s.lip),
      "the Logbook link sits on the site's white list card: background, 1 px edge, 17 px corners, 4 px lip (" + JSON.stringify([s.cardCls, s.bg, s.border, s.radius, s.lip]) + ")");
    ok(/\bmb-row\b/.test(s.rowCls) && s.chev && s.name === "Logbook" && s.href === "/trending-weight-tracker/?view=logbook",
      "it is a list row with the chevron, named 'Logbook', going to the logbook (" + JSON.stringify([s.rowCls, s.chev, s.name, s.href]) + ")");
    ok(s.h >= 48 && s.w >= 48 && s.cardBottom <= s.tabs, "the target is " + s.w + " x " + s.h + " px (48 or more) and, scrolled to the end, the card ends above the tabs (" + s.cardBottom + " <= " + s.tabs + ")");
    await p.focus(".mb-booklink");
    const ring = await p.$eval(".mb-booklink", (e) => { const c = getComputedStyle(e); return c.outlineStyle + " " + c.outlineWidth + " " + c.outlineColor; });
    ok(/^solid 3px rgb\(29, 27, 46\)$/.test(ring), "keyboard focus shows the 3 px ink ring (" + ring + ")");
    // the line icon family (P12): the row's icon is Profile's book.svg at the row icon size, and no pixel glyph is left
    const ic = await p.$eval(".mb-booklink", (a) => { const i = a.querySelector("img"), r = i && i.getBoundingClientRect();
      return { src: i && i.getAttribute("src"), alt: i && i.getAttribute("alt"), w: r && Math.round(r.width), h: r && Math.round(r.height), px: a.querySelectorAll("svg[shape-rendering]").length }; });
    ok(ic.src === "/assets/icons/book.svg" && ic.alt === "" && ic.w === 26 && ic.h === 26 && ic.px === 0, "the Logbook row's icon is the line book.svg (alt '', 26 px) and no pixel glyph is left in it (" + JSON.stringify(ic) + ")");
    const bookOk = await p.evaluate(() => { const i = document.querySelector(".mb-booklink img"); return !!i && i.complete && i.naturalWidth > 0; });
    ok(bookOk, "book.svg loads");
    ok(!m.errors.length, "Logbook link: no page errors " + m.errors.join("; "));
    // the logbook's Edit buttons: the line pen.svg, keeping each button's name; no pixel glyph in the table
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await p.waitForSelector(".mb-book [data-act=edit]"); await sleep(800);
    const pens = await p.$$eval(".mb-book [data-act=edit]", (bs) => bs.map((b) => { const i = b.querySelector("img"); return { src: i && i.getAttribute("src"), alt: i && i.getAttribute("alt"), ok: !!i && i.complete && i.naturalWidth > 0, name: b.getAttribute("aria-label") }; }));
    const pxLeft = await p.$$eval(".mb-book svg[shape-rendering]", (s) => s.length);
    ok(pens.length > 0 && pens.every((x) => x.src === "/assets/icons/pen.svg" && x.alt === "" && x.ok && /^Edit \w{3} \d{1,2}, \d{4}$/.test(x.name)) && pxLeft === 0,
      "every logbook Edit button shows the line pen.svg (alt '') and keeps its name, and no pixel glyph is left in the table (" + pens.length + " buttons, " + pxLeft + " pixel glyphs; first " + JSON.stringify(pens[0]) + ")");
    ok(!m.errors.length, "logbook pens: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
