// Weight tracker (W2): logging and editing weigh-ins on a page left open. Midnight rollover, typed values that
// survive every automatic redraw (midnight, another tab's save, the quiet background refresh), the first-load
// failure card, the local form's unit toggle and the past-rows form.
// Synthetic data on the in-memory stand-in for the staging database (tests/members-harness.js). Never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/weight.browser.js
const { chromium } = require("playwright");
const { member, day, BASE } = require("./members-harness");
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
    ok(await p.locator("form[data-form=goal]").count() === 1 && (await p.inputValue("#wt-target")) === typed && typed !== "", "(d) the goal form stays open with what was typed ('" + typed + "')");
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
    ok(s.w === "182.4" && s.note === "after run" && s.d === day(1) && (await p.getAttribute("[data-unit=kg]", "aria-pressed")) === "true", "182.4 typed, tap kg: the unit changes, the number, note and date stay (" + JSON.stringify(s) + ")");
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

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
