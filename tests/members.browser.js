// Members beta (private preview), part 1 of 2 (sections 1-14): access states, weigh-ins, recovery, account boundaries,
// privacy, motion and layout, stale data, paging, the weight rules, import and moving weigh-ins into the account. Part 2
// is tests/members-2.browser.js (sections 15-19 and the live XP toasts); the two run side by side in the members shard.
// Synthetic data on an in-memory stand-in for the staging database (tests/members-harness.js). Never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/members.browser.js
const { chromium } = require("playwright");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
const { member, SEEDS, R, day, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => day(0);
const HL = require("../assets/js/habits/logic.js");

async function openLog(p) { await p.locator("[data-act=log], [data-act=sheet]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form", { timeout: 5000 }); await sleep(700); }
async function submitLog(p) { await p.click("dialog.mb-sheet[open] button[type=submit]"); }
const rowsFor = (db, d) => db.weight_log.filter((w) => w.logged_on === d);
const HABIT_TEASER = 'main.home .soon[data-preview-tile="habit-tracker"]';
// the database's own rules for weight_log, in small (a real calendar date, 2000-01-01 to today, 0 < weight < 1500):
// a request carrying one bad row is refused whole, as on Postgres
const realDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s)); if (!m) return false; const t = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return t.getUTCDate() === +m[3] && t.getUTCMonth() === m[2] - 1; };
const dbRules = { weight_log: (row, op) => {
  if (op === "delete") return null;
  if (!realDay(row.logged_on)) return { status: 400, code: "22008", message: "date/time field value out of range" };
  if (row.logged_on < "2000-01-01") return { status: 400, code: "23514", message: 'new row for relation "weight_log" violates check constraint "weight_log_logged_on_check"' };
  if (row.logged_on > today()) return { status: 400, code: "23514", message: "logged_on_future", hint: "logged_on_future" };
  if (!(+row.weight > 0 && +row.weight < 1500)) return { status: 400, code: "23514", message: 'violates check constraint "weight_log_weight_check"' };
  // note and tags (20261204000000_weight_tracker.sql): note at most 280 characters, at most 12 tags and 400 characters
  // joined; text with NUL or an unpaired surrogate is refused before any check
  const badText = (t) => typeof t !== "string" || /\u0000/.test(t) || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t);
  if (row.note != null && (badText(row.note) || [...row.note].length > 280)) return { status: 400, code: "23514", message: 'violates check constraint "weight_log_note_length"' };
  if (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(badText) || row.tags.length > 12 || [...row.tags.join(",")].length > 400)) return { status: 400, code: "23514", message: 'violates check constraint "weight_log_tags_size"' };
  return null;
} };

(async () => {
  const b = await chromium.launch();

  console.log("1. Access states");
  {
    // a) the live site with the accounts switch off (the rollback). No member shell, no save controls, profile not available.
    // The launched site is covered by production-mode.browser.js and accounts-switch.browser.js.
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route("https://www.bodymath.io/**", async (route) => { const u = new URL(route.request().url()); if (u.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" }); const res = await route.fetch({ url: BASE + u.pathname + u.search }); if (u.pathname === "/assets/js/layout.js") return route.fulfill({ response: res, body: (await res.text()).replace(/var ACCOUNTS_LIVE = (true|false);/, "var ACCOUNTS_LIVE = false;") }); route.fulfill({ response: res }); });
    const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto("https://www.bodymath.io/profile/"); await sleep(1800);
    ok(/aren.t available yet/i.test(await p.textContent("body")) && !(await p.locator(".mb-tabs").count()), "live host: profile not available, no tab bar");
    await p.goto("https://www.bodymath.io/calorie-calculator-tdee/"); await sleep(900);
    await p.fill("#weight", "180"); await p.click("#form button[type=submit]"); await sleep(900);
    ok(!(await p.locator(".bm-save").count()) && !(await p.locator(".mb-tabs").count()), "live host: calculators free, no Save control or member tabs");
    await p.goto("https://www.bodymath.io/"); await sleep(1500);
    ok(!(await p.locator(".mb-mytools, .mb-tabs").count()), "live host: home unchanged (no My tools, no tabs)");
    ok(await p.locator(HABIT_TEASER).isVisible(), "live host: home shows the Habit Tracker teaser (nobody has Habits here)");
    ok(!errs.length, "live host: no page errors " + errs.join("; "));
    await ctx.close();
  }
  {
    // b) the private beta with the Habits/XP tables unavailable: three tabs, nothing about Habits
    const m = await member(b, { seed: "established", noHabits: true });
    await m.page.goto(m.BASE + "/profile/"); await sleep(2600);
    const tabs = await m.page.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent));
    ok(tabs.join(",") === "Profile,Weight,Calculators", "beta, Habits tables unavailable: tabs " + tabs.join(", "));
    ok(!(await m.page.locator("a[href='/habits/']").count()), "beta: no link to Habits anywhere on the profile");
    await m.page.goto(m.BASE + "/"); await sleep(1800);
    ok(await m.page.isVisible("main.home a.tile[href='/trending-weight-tracker/']") && !(await m.page.locator(".mb-mytools").count()), "member without Habits: home shows the Trending Weight Tracker tile like everyone's, no My tools block");
    ok(!(await m.page.locator("nav.mb-tabs a[href='/habits/']").count()) && await m.page.locator(HABIT_TEASER).isVisible(), "beta: no Habits tab, so home still shows the Habit Tracker teaser");
    ok(!m.errors.length, "beta: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // c) an existing allowlisted tester: four tabs and Today's habits on the profile
    const seed = () => { const s = SEEDS.established(); s.habits = [{ id: "h1", user_id: "U", name: "Take creatine", kind: "binary", cadence: "daily", start_date: day(30), archived_at: null, archived_on: null, sort_order: 1 },
      { id: "h2", user_id: "U", name: "Read", kind: "binary", cadence: "daily", start_date: day(30), archived_at: null, archived_on: null, sort_order: 2 }];
      s.habit_revisions = [{ habit_id: "h1", user_id: "U", effective_from: day(30), target: 1, days: 127 }, { habit_id: "h2", user_id: "U", effective_from: day(30), target: 1, days: 127 }];
      s.habit_entries = [{ habit_id: "h1", user_id: "U", local_date: today(), value: 1, skipped: false }]; return s; };
    const m = await member(b, { seed, tester: true });
    await m.page.goto(m.BASE + "/profile/"); await sleep(3200);
    const tabs = await m.page.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent));
    ok(tabs.join(",") === "Profile,Weight,Habits,Calculators", "allowlisted: tabs " + tabs.join(", "));
    // Profile keeps the three-tab layout (no habits row); today's real count is on the Habits tab
    const prof4 = await m.page.evaluate(() => [...document.querySelectorAll("#profile .mb-page > :not([data-a9a])")].map((e) => e.className.split(" ")[0]).join(","));
    ok(prof4 === "mb-hero,mb-sechead,mb-card,mb-sechead,mb-list,mb-sechead,mb-list" && !(await m.page.locator(".mb-habrow").count()), "allowlisted: Profile has the same layout as with three tabs (" + prof4 + ")");
    await m.page.click(".mb-tab:has-text('Habits')"); await sleep(2600);
    const hday = await m.page.getAttribute(".hb-daypanel", "aria-label").catch(() => "");
    ok(/1 of 2 done/.test(hday || ""), "allowlisted: Habits shows today's real count (" + hday + ")");
    // home: whoever has the Habits tab doesn't get the Habit Tracker's Coming soon teaser. Back from a member screen this
    // tab knows the four tabs, so the first frame already has the tab and not the teaser.
    await m.page.addInitScript((sel) => requestAnimationFrame(() => { const t = document.querySelector(sel);
      window.__ffHabits = { tab: !!document.querySelector("nav.mb-tabs a[href='/habits/']"), teaser: !!t && !t.hidden && t.getBoundingClientRect().height > 0 }; }), HABIT_TEASER);
    await m.page.click(".mb-tab:has-text('Calculators')"); await m.page.waitForURL(m.BASE + "/"); await sleep(2200);
    const ffh = await m.page.evaluate(() => window.__ffHabits);
    ok(ffh && ffh.tab && !ffh.teaser, "allowlisted, home: the first frame has the Habits tab and no Habit Tracker teaser (" + JSON.stringify(ffh) + ")");
    const teaser = m.page.locator(HABIT_TEASER);
    ok(await m.page.locator("nav.mb-tabs a[href='/habits/']").count() === 1 && await m.page.locator(".mb-mytools a[href='/habits/']").count() === 1 && !(await teaser.isVisible()),
      "allowlisted, home: Habits in the tab bar and My tools, no Habit Tracker teaser");
    ok(!(await teaser.isVisible()) && await m.page.locator("main.home a.tile[href='/supplement-research-index/']").isVisible(), "allowlisted, home: the teaser stays hidden (the Supplement Research Index's tile still shows)");
    // a fresh tab (no member shell): the teaser goes once sign-in says Habits, as the Habits tab arrives
    const fresh = await m.ctx.newPage();
    await fresh.goto(m.BASE + "/"); await sleep(2600);
    ok(await fresh.locator("nav.mb-tabs a[href='/habits/']").count() === 1 && !(await fresh.locator(HABIT_TEASER).isVisible()), "allowlisted, home in a new tab: the Habits tab, then no Habit Tracker teaser");
    await fresh.close();
    // signing out on home takes the member chrome away and gives the teaser back
    await m.page.evaluate(() => window.BMAuth.signOut()); await sleep(1500);
    ok(!(await m.page.locator("nav.mb-tabs").count()) && await m.page.locator(HABIT_TEASER).isVisible(), "allowlisted, home, signed out: no tab bar, and the Habit Tracker teaser is back");
    ok(!m.errors.length, "allowlisted: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("2. Weigh-ins: first, same day, second day, units, past date, notes, deletion");
  {
    const m = await member(b, { seed: "empty" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    ok(/Alex/.test(await p.textContent(".mb-hero")) && /Your first weigh-in/.test(await p.textContent("#mb-wcard")) && /Log my first weight/.test(await p.textContent("#mb-wcard [data-act=log][data-mode=first]")), "empty account: the name, Your first weigh-in and Log my first weight, no fake chart");
    ok(!(await p.locator(".mb-spark, .mb-habrow").count()), "empty account: no fake chart, no placeholder streaks");
    await openLog(p);
    ok(/Your first weigh-in/.test(await p.textContent("dialog.mb-sheet[open] h2")), "first weigh-in sheet");
    await p.fill("dialog.mb-sheet[open] input[name=w]", "207.8"); await p.fill("#mb-note", "Start"); await submitLog(p); await sleep(1300);
    ok(rowsFor(m.db, today()).length === 1 && +rowsFor(m.db, today())[0].weight === 207.8 && rowsFor(m.db, today())[0].note === "Start", "first weigh-in saved with its note");
    ok(/Logged today/.test(await p.textContent("#mb-wcard .mb-logged")) && await p.locator("#mb-wcard .mb-logged [data-act=log]").count() === 1 && !(await p.locator("#mb-wcard .mb-btn").count()), "profile confirms once: Logged today, with Edit, in place of the button");
    // same-day correction: Update [date] weigh-in, one row
    await p.reload(); await sleep(2200); await openLog(p);
    ok(/Edit weigh-in/.test(await p.textContent("dialog.mb-sheet[open] h2")) && /Update .* weigh-in/i.test(await p.textContent("dialog.mb-sheet[open] button[type=submit]")), "same day: the sheet says Update [date] weigh-in");
    await p.fill("dialog.mb-sheet[open] input[name=w]", "207.2"); await submitLog(p); await sleep(1200);
    ok(rowsFor(m.db, today()).length === 1 && +rowsFor(m.db, today())[0].weight === 207.2, "same-day correction replaced the entry (one row, 207.2)");
    // a past date, in kg
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2200);
    await p.click("[data-act=sheet]"); await sleep(800);
    await p.fill("dialog.mb-sheet[open] input[type=date]", day(1)); await p.dispatchEvent("dialog.mb-sheet[open] input[type=date]", "change"); await sleep(200);
    await p.click("dialog.mb-sheet[open] [data-u=kg]"); await p.fill("dialog.mb-sheet[open] input[name=w]", "94.5"); await submitLog(p); await sleep(1200);
    const y = rowsFor(m.db, day(1))[0];
    ok(y && y.unit === "kg" && +y.weight === 94.5, "past date in kg saved as entered: " + JSON.stringify(y && { d: y.logged_on, w: y.weight, u: y.unit }));
    // deletion: pencil -> Delete entry (tap twice)
    await p.locator(`.mb-pen[data-date="${day(1)}"]`).click(); await sleep(800);
    await p.click("dialog.mb-sheet[open] [data-act=del]"); await p.click("dialog.mb-sheet[open] [data-act=del]"); await sleep(1100);
    ok(!rowsFor(m.db, day(1)).length, "deletion needs a second tap and removes the entry");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("3. Recovery: a dropped connection, a slow write, repeated taps");
  {
    const m = await member(b, { seed: "notToday", fail: { "weight_log:POST": 1 } }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6"); await p.fill("#mb-note", "Late dinner"); await submitLog(p); await sleep(1100);
    ok(await p.locator("dialog.mb-sheet[open] .mb-err:not([hidden])").count() === 1 && /Try again/i.test(await p.textContent("dialog.mb-sheet[open] button[type=submit]")), "failed write: message and Try again, sheet stays open (mockup 7)");
    ok((await p.inputValue("dialog.mb-sheet[open] input[name=w]")) === "205.6" && (await p.inputValue("#mb-note")) === "Late dinner", "failed write: the entry is still in the form");
    ok(!rowsFor(m.db, today()).length && !/logged today/.test(await p.textContent(".mb-wcard")), "failed write: never shown as saved");
    await submitLog(p); await sleep(1200);
    ok(rowsFor(m.db, today()).length === 1, "Try again saves it once");
    await m.ctx.close();
  }
  {
    const m = await member(b, { seed: "notToday", slow: 1200 }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(4000);
    m.setSlow(1200); await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6");
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await p.click("dialog.mb-sheet[open] button[type=submit]", { force: true, timeout: 500 }).catch(() => {}); await sleep(2600);
    const posts = m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log").length;
    ok(posts === 1 && rowsFor(m.db, today()).length === 1, "repeated taps during a slow write: one write (" + posts + ")");
    await m.ctx.close();
  }

  console.log("4. Profile and tracker agree; export");
  {
    const m = await member(b, { seed: "established" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const prof = (await p.textContent("#mb-wcard .mb-big")).replace(/\s+/g, "");
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const trk = (await p.textContent(".mb-wtcard .wt-st b")).replace(/\s+/g, "");
    ok(prof.slice(0, 5) === trk.slice(0, 5), `profile ${prof} and tracker ${trk} show the same trend`);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2200);
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }).catch(() => null), p.click("[data-act=export]")]);
    const csv = dl ? await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()) : "";
    ok(/date/i.test(csv.split("\n")[0]) && csv.trim().split("\n").length > 20, "CSV export: header and " + (csv.trim().split("\n").length - 1) + " rows");
    await m.ctx.close();
  }

  console.log("5. Account boundaries and browser-only entries");
  {
    const local = [{ date: day(3), weight: 210, unit: "lb", note: "from this device", tags: [], edited: new Date().toISOString() }];
    const m = await member(b, { seed: "empty", local }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    ok(!m.db.weight_log.length, "browser-only weigh-ins are not attached to the account on sign-in");
    ok(/1 weigh-in saved on this device/.test(await p.textContent(".mb-page")), "the Weight tab asks to add or skip them");
    // Skip asks first (W7): nothing leaves this device until the second, explicit tap
    const held = () => p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]").length);
    await p.click("[data-act=local-skip]", { timeout: 3000 }).catch(() => {}); await sleep(500);
    const q = ((await p.textContent(".mb-import").catch(() => "")) || "").replace(/\s+/g, " ");
    ok(/Remove 1 weigh-in from this device\? This can.t be undone\./.test(q) && await p.locator(".mb-import [data-act=local-remove]").count() === 1 && await p.locator(".mb-import [data-act=local-keep]").count() === 1 && await p.locator(".mb-import [data-act=local-export]").count() === 1,
      "Skip: the prompt turns into 'Remove 1 weigh-in from this device? This can’t be undone.' with Remove, Keep them and Export them first (" + q.trim().slice(0, 120) + ")");
    ok(await held() === 1 && !m.db.weight_log.length, "Skip: after the first tap the entry is still on this device");
    const focused = await p.evaluate(() => document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.act : "");
    ok(focused === "local-keep", "Skip: focus moves to Keep them, the safe choice (" + focused + ")");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }).catch(() => null), p.click("[data-act=local-export]", { timeout: 3000 }).catch(() => {})]);
    const lcsv = dl ? await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()) : "";
    ok(/^date,weight,unit/.test(lcsv) && lcsv.includes(day(3) + ",210,lb") && lcsv.includes("from this device") && await held() === 1, "Export them first: a CSV of the entries on this device, and they stay (" + lcsv.split("\n").length + " lines)");
    await p.click("[data-act=local-keep]", { timeout: 3000 }).catch(() => {}); await sleep(400);
    ok(/1 weigh-in saved on this device/.test(await p.textContent(".mb-page")) && await p.locator("[data-act=local-add]").count() === 1 && await held() === 1, "Keep them: the Add or Skip prompt comes back, the entry stays");
    await p.click("[data-act=local-skip]", { timeout: 3000 }).catch(() => {}); await sleep(400);
    await p.click("[data-act=local-remove]", { timeout: 3000 }).catch(() => {}); await sleep(600);
    ok(!m.db.weight_log.length && !(await p.evaluate(() => localStorage.getItem("bm.weighins"))) && !m.log.some((x) => x.m === "POST" && /weight_log/.test(x.path)), "Remove from this device: removed, nothing uploaded, no POST");
    ok(!(await p.locator(".mb-import").count()), "Remove from this device: the prompt is gone");
    await m.ctx.close();
    const m2 = await member(b, { seed: "empty", local }); const p2 = m2.page;
    await p2.goto(m2.BASE + "/trending-weight-tracker/"); await sleep(2600);
    // a failed Add says so and keeps the entry; the next tap works
    m2.setFail({ "weight_log:POST": 1 });
    await p2.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {}); await sleep(1500);
    const er = ((await p2.textContent(".mb-import .mb-err:not([hidden])").catch(() => "")) || "").trim();
    ok(er === "Couldn’t add them just now. They’re still on this device. Try again.", "a failed Add shows '" + er + "'");
    ok(!m2.db.weight_log.length && await p2.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]").length) === 1, "a failed Add keeps the entry on this device and adds no rows");
    ok(!(await p2.locator("[data-act=local-add]").isDisabled({ timeout: 3000 }).catch(() => true)), "a failed Add: the button works again");
    await p2.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {}); await sleep(1800);
    ok(m2.db.weight_log.length === 1 && m2.db.weight_log[0].logged_on === day(3), "Add to my account (second try): uploaded once, to this account");
    ok(!(await p2.evaluate(() => localStorage.getItem("bm.weighins"))) && !(await p2.locator(".mb-import").count()), "after the upload: nothing left on this device, no prompt");
    ok(!m2.errors.length, "Add and retry: no page errors " + m2.errors.join("; "));
    await m2.ctx.close();
  }
  {
    const a = await member(b, { seed: "established", uid: "aaaaaaaa-0000-0000-0000-000000000001" });
    await a.page.goto(a.BASE + "/profile/?view=results"); await sleep(2400);
    const reqs = a.log.filter((x) => x.m === "GET" && /saved_results|weight_log/.test(x.path));
    ok(reqs.length && reqs.every((x) => !/user_id=eq\.(?!aaaaaaaa)/.test(x.q)), "reads ask only for the signed-in account's rows (RLS does the rest)");
    await a.ctx.close();
  }

  console.log("6. Saving from a calculator, signed out: cancel returns to the exact result");
  {
    const m = await member(b, { signedIn: false }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1000);
    await p.fill("#weight", "180"); await p.click("#form button[type=submit]"); await sleep(1200);
    const shown = await p.textContent("#r-opt");
    ok(/Save my protein goal/i.test(await p.textContent(".bm-save")) && /Free with a Bodymath account/.test(await p.textContent(".bm-save")), "result: Save my protein goal, Free with a Bodymath account (mockup 16)");
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    ok(/Save your protein goal/.test(await p.textContent("dialog.mb-sheet[open]")) && new RegExp(shown.trim() + " g / day").test(await p.textContent("dialog.mb-sheet[open] .bm-chip")), "sign-in sheet shows the exact value (mockup 17)");
    await p.click("dialog.mb-sheet[open] [data-act=later]"); await sleep(900);
    ok(!(await p.locator("dialog.mb-sheet[open]").count()) && (await p.textContent("#r-opt")) === shown && (await p.evaluate(() => localStorage.getItem("bm.saveQueue"))) === null, "Maybe later: back to the same result, nothing pending");
    await m.ctx.close();
  }

  console.log("7. Privacy: no weights, notes or names in analytics");
  {
    const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "203.7"); await p.fill("#mb-note", "secret-note-xyz"); await submitLog(p); await sleep(1200);
    // D21-A: no analytics at all on the signed-in tracker or the profile (tests/analytics-scope.browser.js has the rest)
    for (const path of ["/trending-weight-tracker/", "/profile/"]) {
      await p.goto(m.BASE + path); await sleep(2000);
      ok(await p.evaluate(() => typeof window.posthog === "undefined" && typeof window.__ph === "undefined"), "signed in " + path + ": analytics never loads");
    }
    // a calculator page, signed in: analytics loads, anonymous, and carries none of their data
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(2000);
    await p.fill("#weight", "180"); await p.click("#form button[type=submit]"); await sleep(1200);
    const ph = JSON.stringify(await p.evaluate(() => window.__ph || []));
    ok(ph.length > 20, "calculator: analytics did load and record events (" + JSON.parse(ph).length + " calls)");
    ok(!/203\.7|secret-note-xyz|Alex|member@example\.com/.test(ph), "analytics calls carry no weight, note, name or email");
    ok(!JSON.parse(ph).some((c) => c[0] === "identify"), "nobody is identified (no identify call)");
    const init = JSON.parse(ph).find((c) => c[0] === "init");
    ok(!!init && init[2] && init[2].cookieless_mode === "always" && init[2].disable_session_recording === true, "the PostHog stand-in records init and its config: cookieless 'always', session recording off (" + JSON.stringify(init && init[2] && { cookieless_mode: init[2].cookieless_mode, disable_session_recording: init[2].disable_session_recording }) + ")");
    await m.ctx.close();
  }

  {
    // harness self-test (W13): o.tokenTtl sets how long the stored session lives, so page.clock tests late in the day keep a valid sign-in
    const m = await member(b, { seed: "established", tokenTtl: 72 * 3600 }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(1500);
    const s = await p.evaluate(() => { const v = localStorage.getItem("sb-bmreview-auth-token"); return v ? JSON.parse(v) : null; });
    const left = s ? s.expires_at - Math.floor(Date.now() / 1000) : 0;
    ok(left > 71 * 3600 && left <= 72 * 3600, "harness: tokenTtl 72 h gives a session that expires in 72 h (" + Math.round(left / 3600) + " h)");
    await m.ctx.close();
  }

  console.log("8. Keyboard, reduced motion, sizes");
  {
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await p.focus("#mb-wcard [data-act=log]"); await p.keyboard.press("Enter"); await sleep(150);
    ok(await p.locator("dialog.mb-sheet[open]").count() === 1, "reduced motion: the sheet is open at once");
    await p.keyboard.press("Escape"); await sleep(200);
    ok(!(await p.locator("dialog.mb-sheet[open]").count()) && await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === "log"), "Escape closes the sheet and focus returns to Log today's weight");
    await p.click(".mb-tab[href='/trending-weight-tracker/']"); await p.waitForURL("**/trending-weight-tracker/"); await sleep(1500);
    ok(!(await p.locator(".mb-grow").count()), "reduced motion: no growing card between Profile and Weight");
    await m.ctx.close();
  }
  for (const w of [320, 375, 390, 430, 1440]) {
    const m = await member(b, { seed: "established", tester: true, width: w, height: w > 500 ? 900 : 844, dpr: 1 }); const p = m.page; const bad = [];
    for (const path of ["/profile/", "/profile/?view=goals", "/profile/?view=results", "/profile/?view=settings", "/profile/?view=privacy", "/profile/character/", "/trending-weight-tracker/", "/trending-weight-tracker/?view=logbook"]) {
      await p.goto(m.BASE + path); await sleep(1800);
      const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      if (r.sw > r.iw) bad.push(path + " " + r.sw);
    }
    ok(!bad.length, `${w}px: no sideways scroll on any member screen ${bad.join(", ")}`);
    ok(!m.errors.length, `${w}px: no page errors ${m.errors.join("; ")}`);
    await m.ctx.close();
  }

  console.log("9. Follow-up fixes: continuity, chart motion, spacing, the example, Habits for testers");
  const habitsSeed = () => { const s = SEEDS.notToday(), t = day(0), st = day(30), H = (id, name, tpl, icon, kind, unit, qa, cad, so) => ({ id, user_id: "U", name, template: tpl, icon, color: "lavender", kind, unit, quick_add: qa, cadence: cad, start_date: st, archived_at: null, archived_on: null, reminder_enabled: false, sort_order: so, version: 1 });
    s.habits = [H("h1", "Steps", "steps", "steps", "amount", "steps", 1000, "daily", 1), H("h2", "Take creatine", "creatine", "jar", "binary", null, null, "daily", 2), H("h3", "Read", "read", "book", "binary", null, null, "daily", 3), H("h4", "Train", "train", "dumbbell", "binary", null, null, "weekly", 4)];
    s.habit_revisions = [["h1", 8000], ["h2", 1], ["h3", 1], ["h4", 3]].map((x) => ({ habit_id: x[0], user_id: "U", effective_from: st, target: x[1], days: 127 }));
    s.habit_entries = [{ habit_id: "h1", user_id: "U", local_date: t, value: 6200, skipped: false, version: 1 }, { habit_id: "h3", user_id: "U", local_date: t, value: 1, skipped: false, version: 1 }];
    s.habits.push(H("h5", "Stretch", "stretch", "star", "binary", null, null, "daily", 5)); s.habits[4].start_date = day(3);
    s.habits.push(H("h6", "Drink a full glass of water before every single meal", "water", "drop", "binary", null, null, "daily", 6));
    s.habit_revisions.push({ habit_id: "h6", user_id: "U", effective_from: day(30), target: 1, days: 127 });
    s.habit_revisions.push({ habit_id: "h5", user_id: "U", effective_from: day(3), target: 1, days: 127 });
    s.habit_week_pauses = []; return s; };
  {
    // the site's footer ends every member screen (it used to go when someone signed in), clear of the tab bar; and the
    // wordmark's pixel shadow is home's, in proportion to its size
    for (const o of [{}, { live: true }, { width: 360 }, { phone: false, width: 1280, height: 900 }]) {
      const m = await member(b, { seed: "established", reduced: true, ...o }); const p = m.page, bad = [], tag = JSON.stringify(o); let home = null;
      for (const u of ["/", "/profile/", "/trending-weight-tracker/", "/trending-weight-tracker/?view=logbook", "/profile/?view=settings", "/profile/?view=privacy", "/profile/character/"].concat(o.live ? [] : ["/progress-photos/"])) {   // photos: the test site only
        await p.goto(m.BASE + u); await p.waitForSelector(".mb-tabs"); await sleep(1300); await p.evaluate(() => scrollTo(0, 1e6)); await sleep(500);
        const s = await p.evaluate(() => { const q = (e) => (e && e.getClientRects().length ? e.getBoundingClientRect() : null), f = document.querySelector(".site-footer"), w = q(f.querySelector(".by-wrap")), l = q(f.querySelector(".bm-legal")), g = q(f.querySelector(".peek-guy")), t = q(document.querySelector(".mb-tabs"));
          const own = document.querySelectorAll("main a[data-legal]").length, mark = document.querySelector(".site-header .brand-mark, main.home .brand h1"), c = getComputedStyle(mark), px = parseFloat(c.fontSize);
          const hit = [...f.querySelectorAll("a[href]")].filter((a) => a.getClientRects().length).every((a) => { const r = a.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === a || a.contains(e); });
          return { tiny: !!g && !!w, last: l ? l.bottom : w ? w.bottom : 0, tabs: t.top, dup: own > 0 && !!l, none: !own && !l, hit, shadow: c.textShadow.replace(/-?[\d.]+px/g, (n) => (parseFloat(n) / px).toFixed(2)), icon: mark.querySelector("svg").innerHTML }; });
        const gap = Math.round(s.tabs - s.last); if (!home) home = s;
        if (!s.tiny || !s.hit || s.dup || s.none || gap < 20 || gap > 40) bad.push(u + " " + JSON.stringify({ ...s, icon: undefined, gap }));
        if (s.shadow === "none" || s.shadow !== home.shadow || s.icon !== home.icon) bad.push(u + ": wordmark " + s.shadow + " vs home " + home.shadow);
      }
      ok(!bad.length, tag + ": every member screen ends with the footer, its links tappable above the tab bar and never listed twice, and has home's wordmark shadow" + (bad.length ? ": " + bad.join(" | ") : ""));
      const errs = m.errors.filter((e) => !/unknown RPC photo_usage/.test(e));   // Settings asks for it; this stand-in has no photos
      ok(!errs.length, tag + ": no page errors " + errs.join("; ")); await m.ctx.close();
    }
  }
  {
    // a) from the first frame of every member screen: the tab bar, no public menu, no Habits app header, and the footer never in the first view
    //    (it waits below the screen: it must not ride up while a screen is still loading);
    //    a screen seen before in this tab shows its last view at once (no empty frame)
    const m = await member(b, { seed: "established", tester: true }); const p = m.page;
    await m.ctx.addInitScript(() => {
      const log = []; let n = 0; const vis = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0; };
      const st = () => { const r = document.querySelector("#profile, #tracker, #habits, main.home"); log.push({ tabs: document.querySelectorAll(".mb-tab").length, pub: vis(".site-header .nav") || vis(".hb-top"), foot: vis(".site-footer") && document.querySelector(".site-footer").getBoundingClientRect().top < innerHeight - 90 && scrollY < 2, h: r ? r.getBoundingClientRect().height : 0, held: !!document.querySelector(".mb-held") }); if (++n < 40) requestAnimationFrame(st); else sessionStorage.setItem("__fl" + location.pathname, JSON.stringify(log)); };
      requestAnimationFrame(st);
    });
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    for (const s of ["/trending-weight-tracker/", "/habits/", "/", "/profile/", "/trending-weight-tracker/"]) { await p.click(`.mb-tab[href='${s}']`); await sleep(1700); }
    const logs = await p.evaluate(() => ["/trending-weight-tracker/", "/habits/", "/", "/profile/"].map((u) => JSON.parse(sessionStorage.getItem("__fl" + u) || "[]")));
    ok(logs.every((l) => l.length && l.every((x) => x.tabs >= 3)), "every frame of every member screen has the tab bar");
    ok(logs.every((l) => l.every((x) => !x.pub)), "no frame shows the public Calculators menu or the Habits app header");
    ok(logs.every((l) => l.every((x) => !x.foot)), "no frame has the footer in the first view: it stays below the screen while one loads");
    ok(logs[3][0] && logs[3][0].held && logs[3][0].h > 300, "coming back to Profile: its last view is there in the first frame (" + Math.round(logs[3][0].h) + " px)");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // b) the chart: one frame, the same days moving point by point, ending exactly on the real card; timing 0-400 / 450-950.
    //    It grows from the card's own link and back with Back; a tab bar trip is the slide (section 7 of
    //    tests/members-tabs.browser.js), so 'into Weight' taps the card and 'back to Profile' is the browser's Back.
    const m = await member(b, { seed: "established", tester: true }); const p = m.page;
    const go = async (s) => { if (s === "/profile/") await p.goBack(); else await p.click("#mb-wcard a.mb-wtop"); };
    await m.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    const real = () => { const c = document.querySelector("#mb-wcard, #mb-wchart"), path = c.querySelector("path[data-pts]"), M = path.getScreenCTM(), raw = JSON.parse(path.getAttribute("data-pts")), r = c.getBoundingClientRect(); const P = (q) => [M.a * q[1] + M.c * q[2] + M.e, M.b * q[1] + M.d * q[2] + M.f]; return { box: [r.x, r.y, r.width, r.height], a: P(raw[0]), z: P(raw[raw.length - 1]) }; };
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    for (const [name, s] of [["into Weight", "/trending-weight-tracker/"], ["back to Profile", "/profile/"]]) {
      await go(s); await sleep(1700);
      const log = await p.evaluate(() => window.__BM_GROW_LOG), r = await p.evaluate(real), L = log[log.length - 1];
      const both = log.filter((x) => x.old > 0.05 && x.nu > 0.05), light = log.filter((x) => x.bg && Math.max(...x.bg) > 60);
      ok(log.length > 10 && !both.length && !light.length, name + ": a night card all the way, its old words gone before the new ones come (" + log.length + " frames, " + light.length + " light, " + both.length + " with both)");
      const dl = Math.max(Math.abs(L.pts[0][1] - r.a[0]), Math.abs(L.pts[0][2] - r.a[1]), Math.abs(L.pts[1][1] - r.z[0]), Math.abs(L.pts[1][2] - r.z[1]));
      const db = Math.max(Math.abs(L.box.x - r.box[0]), Math.abs(L.box.y - r.box[1]), Math.abs(L.box.w - r.box[2]), Math.abs(L.box.h - r.box[3]));
      ok(L.match && dl < 0.5 && db < 0.5, name + ": the same 30 days, line ends on the real chart (" + dl.toFixed(2) + " px), frame on the real card (" + db.toFixed(2) + " px)");
      const at = (ms) => log.find((x) => x.ms >= ms) || {};
      ok(L.ms >= 950 && at(400).old < 0.01 && at(450).nu < 0.01 && at(950).nu === 1 && log[0].old === 1, name + ": card details out over 0-400 ms, in over 450-950 ms; the rest of the screen once the card has passed (ends at " + L.ms + " ms)");
      ok(await p.locator(".mb-grow, .mb-grow-line").count() === 0, name + ": the overlay is gone, one card left");
    }
    // another range on Weight: the lines don't cover the same days, so nothing pretends to match
    await go("/trending-weight-tracker/"); await sleep(1700);
    await p.locator(".wt-ranges button", { hasText: "90" }).click(); await sleep(600);
    await p.evaluate(() => { sessionStorage.setItem("__x", "1"); });
    await m.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    await go("/profile/"); await sleep(1700);
    const lq = await p.evaluate(() => window.__BM_GROW_LOG);
    ok(lq.length > 1 && lq.slice(1).every((x) => !x.match) && await p.locator(".mb-grow").count() === 0, "90 days on Weight: a quiet cross-fade, no line drawn between different days");
    await m.ctx.close();
    // very little history (3 days): still the same days on both
    const m2 = await member(b, { seed: () => { const s = SEEDS.empty(); s.weight_log = SEEDS.established().weight_log.slice(-3); return s; } }); const p2 = m2.page;
    await m2.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    await p2.goto(m2.BASE + "/profile/"); await sleep(2400); await p2.click("#mb-wcard a.mb-wtop", { force: true }); await sleep(1700);
    const l2 = await p2.evaluate(() => window.__BM_GROW_LOG);
    ok(l2.length && l2[l2.length - 1].match, "three days of history: the line still moves point by point");
    await m2.ctx.close();
  }
  {
    // c) spacing at 390 x 844: the weight panel clears the tabs on arrival, the page ends 24-32 px above them; the Weight card leaves room for the next milestone
    const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const pf = await p.evaluate(() => { const rows = [...document.querySelectorAll(".pf-statlist .mb-row")]; return { rows: rows.length, wcard: document.querySelector("#mb-wcard").getBoundingClientRect().bottom + 5, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top, card: document.querySelector("#mb-wcard").getBoundingClientRect().height, bg: getComputedStyle(document.querySelector(".mb-tabs")).backgroundColor }; });
    // the room keeps its original size (358 px box, 331 px of walls on a 390 px phone); Profile scrolls instead
    const rm = await p.evaluate(() => Math.round(document.querySelector(".pf-room-cv").getBoundingClientRect().width));
    ok(rm === 358, "Profile: the room is at its original size on a 390 px phone (" + rm + " px box)");
    await p.evaluate(() => scrollTo(0, 1e6)); await sleep(300);
    ok(pf.rows === 5 && pf.wcard <= pf.tabs, "Profile: on arrival the chart and Log today's weight end above the tabs (" + Math.round(pf.wcard) + " ≤ " + Math.round(pf.tabs) + "); five stat rows");
    const sc = await p.evaluate(() => ({ end: document.querySelector("#profile .mb-page > :last-child").getBoundingClientRect().bottom + 6, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top,
      tiny: document.querySelector(".site-footer .peek-guy").getBoundingClientRect().top, links: document.querySelector(".site-footer .bm-legal").getBoundingClientRect().bottom, figures: document.querySelectorAll(".site-footer .peek-guy").length, navs: document.querySelectorAll(".bm-legal").length }));
    ok(sc.figures === 1 && sc.navs === 1 && sc.tiny - sc.end >= 24 && sc.tiny - sc.end <= 70, "Profile: scrolled to the end, the site's footer (one Tiny, one set of legal links) starts " + Math.round(sc.tiny - sc.end) + " px under the last section (24-70)");
    ok(sc.tabs - sc.links >= 20 && sc.tabs - sc.links <= 32, "Profile: and its links end " + Math.round(sc.tabs - sc.links) + " px above the tabs (20-32)");
    // Tony, Dec 30: Your stats is a dark panel with the sky's stars in it, readable in every row; so are the weight card and Current goals (Dec 31), with every title outside its box
    const look = await p.evaluate(() => {
      const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number), lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const list = document.querySelector(".pf-statlist"), bg = rgb(getComputedStyle(list).backgroundColor), low = [];
      list.querySelectorAll(".mb-row, .mb-rl, .mb-rv, .mb-rv small, .pf-plus, svg").forEach((e) => { const r = (lum(rgb(getComputedStyle(e).color)) + .05) / (lum(bg) + .05); if (r < 7) low.push((e.getAttribute("class") || e.tagName) + " " + r.toFixed(1)); });
      const pane = list.querySelector("canvas.sky-pane"), c = pane && pane.getContext("2d").getImageData(0, 0, pane.width, pane.height).data, seen = new Set();
      if (c) for (let i = 0; i < c.length; i += 4) seen.add(c[i] << 16 | c[i + 1] << 8 | c[i + 2]);
      const of = (s) => { const x = getComputedStyle(document.querySelector(s)); return [x.backgroundColor, x.borderColor, x.borderWidth, x.borderRadius, x.boxShadow].join(" / "); };
      return { bg: bg.join(), low, colours: seen.size, panes: list.querySelectorAll(".sky-pane").length, w: of("#mb-wcard"), g: of(".pf-goalrow"), s: of(".pf-statlist"),
        heads: ["#mb-wcard", ".pf-goalrow", ".pf-statlist"].map((q) => { const e = document.querySelector(q), h = e.previousElementSibling; return h && h.matches(".mb-sechead") && !e.querySelector("h2") ? h.querySelector("h2").textContent : ""; }).join(),
        stars: ["#mb-wcard", ".pf-goalrow"].every((q) => document.querySelectorAll(q + " > .sky-pane").length === 1) };
    });
    ok(look.bg === "29,27,46" && !look.low.length, "Your stats: the dark panel, its words, icons, chevrons and + at 7:1 or better" + (look.low.length ? " " + look.low.join(" | ") : ""));
    ok(look.panes === 1 && look.colours > 2, "Your stats: one night sky painted inside it, stars and all (" + look.colours + " colours)");
    ok(look.w === look.s && look.g === look.s && look.stars, "Weight trend, Current goals and Your stats are one dark panel: ground, border, corners, lip and stars (" + look.w + ")");
    ok(look.heads === "Weight trend,Current goals,Your stats", "each title is outside its box, above it (" + look.heads + ")");
    // the name in the middle, and on its own line the way to change the character
    const nm = await p.evaluate(() => { const a = document.querySelector(".mb-name"), n = a.querySelector(".pf-nametext"), e = a.querySelector(".pf-editchar"), t = e.lastElementChild, mid = (x) => { const r = document.createRange(); r.selectNodeContents(x); const b = r.getBoundingClientRect(); return b.left + b.width / 2; }, room = document.querySelector(".pf-room").getBoundingClientRect(), A = getComputedStyle(a, "::after");
      return { off: Math.abs(mid(n) - (room.left + room.width / 2)), below: e.getBoundingClientRect().top - n.getBoundingClientRect().bottom, words: t.textContent, line: getComputedStyle(t).textDecorationLine, pen: !!e.querySelector("svg"), href: a.getAttribute("href"), h: a.getBoundingClientRect().height }; });
    ok(nm.off <= 1.5 && nm.below >= 4 && nm.words === "Edit character" && nm.line === "underline" && nm.pen && nm.href === "/profile/character/" && nm.h >= 48, "the name is centred, with the pen and an underlined 'Edit character' on the line below (" + JSON.stringify(nm) + ")");
    await p.evaluate(() => scrollTo(0, 0)); await sleep(200);
    ok(pf.card <= 180, "Profile: the weight card is " + Math.round(pf.card) + " px (its title is outside it now)");
    ok(pf.bg === "rgb(255, 255, 255)", "the tab bar is opaque");
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    const wt = await p.evaluate(() => ({ card: document.querySelector("#mb-wchart").getBoundingClientRect().height, ms: document.querySelector(".mb-msc").getBoundingClientRect().bottom + 6, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top, fine: document.querySelectorAll("#mb-wchart .wc-fine, #mb-wchart .wc-band").length, tail: document.querySelectorAll("#mb-wchart .wc-tail").length,
      fill: (() => { const u = document.querySelector("#mb-wchart .wc-under"), t = document.querySelector("#mb-wchart path[data-pts]"); return u && t ? u.getBBox().y + u.getBBox().height <= +t.getAttribute("data-base") + 0.5 : false; })(), unit: document.querySelector("#mb-wchart .wt-st:last-child b").textContent }));
    const hd = await p.evaluate(() => { const T = document.querySelector("#tracker"), r = (q) => T.querySelector(q).getBoundingClientRect(), w = innerWidth / 2, mid = (b) => Math.abs(b.left + b.width / 2 - w);
      const small = [], tw = document.createTreeWalker(T, NodeFilter.SHOW_TEXT); while (tw.nextNode()) { const e = tw.currentNode.parentElement; if (tw.currentNode.data.trim() && e.getClientRects().length && !e.closest(".sr-only") && parseFloat(getComputedStyle(e).fontSize) < 17) small.push(tw.currentNode.data.trim().slice(0, 20)); }
      const li = [...T.querySelectorAll(".wt-predlist li")].map((e) => { const b = e.getBoundingClientRect(); return [...e.children].map((c) => { const k = c.getBoundingClientRect(); return Math.abs((k.top - b.top) - (b.bottom - k.bottom)); }); }).flat();
      const wk = r(".mb-msc .pf-char, .mb-msc canvas:not(.sky-pane), .mb-msc img, .mb-msc svg.wk"), row = r(".mb-msrow");
      return { icon: r(".wt-hicon").height, mids: [mid(r(".wt-hicon")), mid(r(".wt-head h1")), mid(r(".wt-lede"))], h1: T.querySelector("h1").textContent, small, li, card: r("#mb-wchart").bottom + 4, walker: wk.height, clear: wk.top - row.bottom }; });
    ok(hd.icon === 38 && hd.mids.every((x) => x < 1) && hd.h1 === "Trending Weight Tracker", "Weight has a tool's header: icon, name and line, centred (" + JSON.stringify(hd.mids) + ")");
    ok(!hd.small.length, "Weight: no words under 17 px" + (hd.small.length ? " " + hd.small.join(" | ") : ""));
    ok(hd.li.length >= 4 && hd.li.every((x) => x <= 2), "predictions: both sides of each row are centred between its rules (" + hd.li.map((x) => x.toFixed(1)) + ")");
    ok(hd.walker >= 84 && hd.clear >= 4, "the next milestone: the character is " + Math.round(hd.walker) + " px tall and " + Math.round(hd.clear) + " px clear of the words above");
    ok(wt.card <= 370 && hd.card <= wt.tabs, "Weight: chart card " + Math.round(wt.card) + " px (was 446), all of it above the tabs (" + Math.round(hd.card) + " ≤ " + Math.round(wt.tabs) + ")");
    // Tony's order and one card style (2026-12-30): the trend, the next milestone on the night panel, predictions, the logbook
    const od = await p.evaluate(() => { const T = document.querySelector("#tracker"), at = (q) => T.querySelector(q), l = [["trend", "#mb-wchart"], ["milestone", ".mb-msc"], ["predictions", ".wt-predict"], ["logbook", ".mb-booklink"]].map(([n, q]) => [n, at(q).getBoundingClientRect().top]);
      const edge = (e) => { const c = getComputedStyle(e); return [c.borderLeftColor, c.borderLeftWidth, c.borderBottomLeftRadius, c.boxShadow].join(" "); };
      return { order: l.sort((a, b) => a[1] - b[1]).map((x) => x[0]).join(), foot: edge(at(".wt-foot")), predict: edge(at(".wt-predict")), night: getComputedStyle(at(".mb-msc")).backgroundColor, nightP: getComputedStyle(at(".wt-predict")).backgroundColor, ms: edge(at(".mb-msc")), stars: !!at(".mb-msc .sky-pane") && !!at(".wt-predict .sky-pane") }; });
    ok(od.order === "trend,milestone,predictions,logbook", "Weight: the trend, the next milestone, predictions, then the logbook (" + od.order + ")");
    ok(/^rgb\(29, 27, 46\) 1px 17px rgb\(140, 128, 220\) 0px 6px 0px/.test(od.foot), "Weight: the chart is a night panel with the lavender lip (" + od.foot + ")");
    ok(od.night === "rgb(29, 27, 46)" && od.nightP === od.night && od.ms === od.predict && od.stars, "Weight: the next milestone and the predictions are one night panel, with its stars (" + od.predict + ")");
    // the lines go right across, over the fill and under the data, for every range and in the predictions
    const lines = () => p.evaluate(() => ["#wt-chart", ".wt-predict .wt-chart"].map((q) => { const h = document.querySelector(q), all = [...h.querySelectorAll("*")], ix = (s) => all.map((e, i) => (e.matches(s) ? i : -1)).filter((i) => i >= 0);
      const g = [...h.querySelectorAll(".wc-grid:not(.wc-vgrid)")], bg = h.querySelector(".wc-plotbg"), w = bg ? +bg.getAttribute("width") : 0, back = ix(".wc-under, .wc-fill, .wc-future, .wc-plotbg"), gi = ix(".wc-grid"), data = ix("path[data-pts], .wc-dot, .wc-stem, .wc-tip-dot, .wc-trend2");
      return { n: g.length, wide: g.every((e) => +e.getAttribute("x2") - +e.getAttribute("x1") >= w - 1), back: back.length > 0 && Math.max(...back) < Math.min(...gi), data: data.length > 0 && Math.max(...gi) < Math.min(...data), seen: g.every((e) => getComputedStyle(e).stroke !== (h.querySelector(".wc-under") ? getComputedStyle(h.querySelector(".wc-under")).fill : "")) }; }));
    for (const k of ["7", "90", "365", "30"]) { await p.click(`#mb-wchart [data-range="${k}"]`); await sleep(250); const l = await lines(); ok(l.every((x) => x.n > 1 && x.wide && x.back && x.data && x.seen), "Weight, " + k + " days: the gridlines cross the whole plot, over the fill, behind the data (" + JSON.stringify(l.map((x) => x.n)) + " lines)"); }
    ok(wt.fine === 0 && wt.tail === 0 && wt.fill, "Weight: no minor grid or dashed tail in the card; the fill stops above the dates");
    ok(!/wk/.test(wt.unit), "Weight: units once per value (" + wt.unit.trim() + ")");
    // settings: the last row clears the tabs when scrolled to the end
    await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2200); await p.evaluate(() => scrollTo(0, 1e6)); await sleep(300);
    const st = await p.evaluate(() => { const all = [...document.querySelectorAll("#profile a, #profile button")].filter((e) => e.getBoundingClientRect().height > 0); const l = all[all.length - 1]; return [l.getBoundingClientRect().bottom, document.querySelector(".mb-tabs").getBoundingClientRect().top]; });
    ok(st[0] <= st[1], "Settings: the last action clears the tab bar (" + Math.round(st[0]) + " ≤ " + Math.round(st[1]) + ")");
    await m.ctx.close();
  }
  {
    // d) a first weigh-in is confirmed once: the card, no toast on top
    const m = await member(b, { seed: "calorieOnly" }); const p = m.page;
    await m.ctx.addInitScript(() => { if (!sessionStorage.getItem("__js")) { sessionStorage.setItem("bm.justSaved", JSON.stringify({ calculator: "tdee" })); sessionStorage.setItem("__js", "1"); } });
    await p.goto(m.BASE + "/profile/"); await sleep(2400); await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "207.8"); await submitLog(p); await sleep(1400);
    ok(/Logged today/.test(await p.textContent("#mb-wcard")) && !(await p.locator(".bm-toast.on").count()), "first weigh-in: the card says it, no 'Weight logged.' toast");
    ok(/Weight logged/.test(await p.evaluate(() => [...document.querySelectorAll("[role=status].sr-only")].map((x) => x.textContent).join(" "))), "first weigh-in: said once to screen readers");
    await m.ctx.close();
  }
  {
    // d2) Save, then "View in your profile": the saved value is fully in view (above the tabs) before its ring begins;
    // a smooth, minimal scroll when needed (one jump with reduced motion); History-only results ring History; no
    // scroll on any other visit
    const watch = () => { window.__hl = []; window.__sc = 0; addEventListener("scroll", () => window.__sc++, { passive: true });
      new MutationObserver(() => { document.querySelectorAll(".pf-hl").forEach((e) => { if (e.__seen) return; e.__seen = 1; const r = e.getBoundingClientRect(), tb = document.querySelector(".mb-tabs");
        window.__hl.push({ key: e.dataset.hl, top: r.top, bottom: r.bottom, vis: innerHeight - (tb ? tb.getBoundingClientRect().height : 0), y: scrollY, scrolls: window.__sc }); }); })
        .observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] }); };
    const viewSaved = async (o, url, fill, how) => {
      const m = await member(b, Object.assign({ seed: "notToday" }, o)); const p = m.page; await m.ctx.addInitScript(watch);
      await p.goto(m.BASE + url); await sleep(1500); await fill(p); await sleep(1300);
      await p.evaluate(() => { const c = document.querySelector(".bm-save"); scrollBy({ top: c.getBoundingClientRect().top - 300, behavior: "instant" }); });
      await p.click(".bm-save [data-act=save]"); await sleep(1500);
      if (how === "direct") await p.goto(m.BASE + "/profile/"); else await p.click(".bm-save a:has-text('View in your profile')");
      await p.waitForSelector(".pf-goalrow"); await sleep(3600);
      const r = await p.evaluate(() => ({ hl: window.__hl, y: scrollY, left: document.querySelectorAll(".pf-hl").length })); await m.ctx.close(); return r;
    };
    const protein = async (p) => { await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); };
    // A box or a row of choices under a ruler (dial.js) is hidden and is set as the ruler does; tests/dial.browser.js works the rulers by hand.
    const write = async (p, id, v) => { const b = p.locator("#" + id); if (await b.isVisible()) return b.fill(v); await b.evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, v); };
    const muscle = async (p) => { for (const [k, v] of [["height-ft", "5"], ["height-in", "10"], ["weight", "180"], ["wrist", "7"], ["ankle", "9"], ["bf", "20"]]) await write(p, k, v); await p.evaluate(() => document.querySelector('#years button[data-value="0"]').click()); await p.click("#form button[type=submit]"); };   // main asks how long you've trained, no default
    const seen = (h) => h && h.top >= 0 && h.bottom <= h.vis;
    let r = await viewSaved({ width: 390, height: 844 }, "/protein-calculator-1/", protein);
    let h = r.hl[0];
    ok(h && h.key === "g:protein" && seen(h) && h.y > 0 && h.scrolls > 2 && h.bottom >= h.vis - 24 && r.left === 0, "View in your profile: the protein goal scrolls smoothly just into view, then rings, then the ring clears (" + (h ? Math.round(h.top) + "-" + Math.round(h.bottom) + " of " + Math.round(h.vis) + ", " + h.scrolls + " scroll steps" : "no ring") + ")");
    r = await viewSaved({ width: 390, height: 844, reduced: true }, "/protein-calculator-1/", protein); h = r.hl[0];
    ok(h && seen(h) && h.scrolls <= 2, "View in your profile, reduced motion: one jump, then the ring (" + (h ? h.scrolls + " scroll events" : "no ring") + ")");
    r = await viewSaved({ width: 320, height: 568 }, "/muscle-gain-potential-calculator/", muscle); h = r.hl[0];
    ok(h && h.key === "results" && seen(h), "View in your profile, a History-only result (muscle gain) at 320 x 568: History is brought into view and rung");
    r = await viewSaved({ width: 390, height: 844 }, "/protein-calculator-1/", protein, "direct");
    ok(r.hl.length && r.hl[0].y === 0 && r.hl[0].scrolls === 0, "Profile opened another way after a save: no scroll (the value is still rung in place)");
    const m = await member(b, { seed: "notToday" }); const p = m.page; await m.ctx.addInitScript(watch);
    await p.goto(m.BASE + "/profile/"); await p.waitForSelector(".pf-goalrow"); await sleep(2400);
    const plain = await p.evaluate(() => ({ y: scrollY, n: window.__hl.length }));
    ok(plain.y === 0 && plain.n === 0, "a plain Profile visit: no scroll, no ring");
    await m.ctx.close();
  }
  {
    // e) the signed-out example fits the first screen and its caption uses the numbers on screen
    const m = await member(b, { signedIn: false }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    const ex = await p.evaluate(() => ({ note: document.querySelector(".wt-ctanote").getBoundingClientRect().bottom, cap: document.querySelector(".wt-caption").textContent }));
    ok(ex.note <= 844, "example: title, example, caption, button and note in the first 844 px (" + Math.round(ex.note) + ")");
    ok(/^The scale jumped [\d.]+ lb in a day\. The trend fell [\d.]+ lb in 30 days\.$/.test(ex.cap), "example caption from its own numbers: " + ex.cap);
    await p.locator(".wt-ranges button", { hasText: "7" }).first().click(); await sleep(500);
    const c7 = await p.textContent(".wt-caption");
    ok(/in 7 days\.$/.test(c7) || /dots jump/.test(c7), "the caption follows the range shown: " + c7);
    // f) every range button shows its own days: the drawn line, the corner label and the caption
    const seen = {};
    for (const [k, days, words] of [["7", 7, "7 days"], ["30", 30, "30 days"], ["90", 91, "90 days"], ["365", 365, "1 year"]]) {
      await p.click(`.wt-example [data-range="${k}"]`);
      const g = await p.evaluate(() => { const t = document.querySelector("#wt-chart path[data-pts]"); return { n: JSON.parse(t.getAttribute("data-pts")).length, d: t.getAttribute("d"), tag: document.querySelector(".mb-exhead .mb-small").textContent, cap: document.querySelector(".wt-caption").textContent }; });
      ok(g.n === days && g.tag === words && g.cap.endsWith(" in " + words + ".") && !seen[g.d], "example, " + k + ": " + g.n + " days drawn, '" + g.tag + "', '" + g.cap + "'");
      seen[g.d] = 1;
    }
    await m.ctx.close();
  }
  {
    // g) the chart grows with the scroll, its bottom edge still, on the example and on the Weight tab; not with reduced motion
    // (the chart is as tall as it looks: from its top to the end of its dates, which slide down over it, weight-chart.js slide())
    const size = (p) => p.evaluate(() => { const s = document.querySelector("#wt-chart svg"), d = document.querySelector(".wt-foot .wc-dates"), b = (d || s).getBoundingClientRect().bottom; return { y: scrollY, h: Math.round(b - s.getBoundingClientRect().top), bottom: b, len: document.documentElement.scrollHeight }; });
    const to = async (p, y) => { await p.evaluate((v) => scrollTo(0, v), y); await sleep(120); return size(p); };
    for (const [name, o, rest, full] of [["example", { signedIn: false }, 140, 195], ["Weight tab", { seed: "established" }, 160, 222]]) {
      const m = await member(b, o), p = m.page;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await p.waitForSelector("#wt-chart svg"); await sleep(2400);
      const a = await size(p), c = await to(p, 30), d = await to(p, 900), e = await to(p, 30), f = await to(p, 0);
      ok(a.h === rest && c.h === rest + 30 && Math.abs(c.bottom - a.bottom) < 1, name + ": 30 px of scroll adds 30 px of chart (" + a.h + " -> " + c.h + "), bottom edge still (" + a.bottom.toFixed(1) + " -> " + c.bottom.toFixed(1) + ")");
      ok(d.h === full && e.h === c.h && f.h === rest, name + ": it stops 39% taller, " + (full - rest) + " px (" + d.h + ") and shrinks back on the way up (" + e.h + ", " + f.h + ")");
      ok([a, c, d, e, f].every((x) => x.len === a.len), name + ": the page keeps its length while the chart grows (" + a.len + " px)");
      // a thumb scroll, frame by frame, read before the page's scripts have caught up with the scroll (what a phone paints
      // first): what is under the chart stays still, down and back up (a chart that only got taller shivered here)
      const cdp = await m.ctx.newCDPSession(p); await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      await p.evaluate(() => { window.__f = []; (function t() { const q = (s) => document.querySelector(s).getBoundingClientRect(), y = scrollY; window.__f.push([y, q(".wt-foot .wc-dates").bottom, q("#mb-wchart, .wt-example").top + y, q(".wt-rest").top - q(".wt-foot").bottom]); requestAnimationFrame(t); })(); });
      const thumb = async (from, by) => { const T = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 195, y }] }); await T("touchStart", from); for (let i = 1; i <= 25; i++) { await T("touchMove", from + by * i / 25); await sleep(16); } await T("touchEnd"); await sleep(150); };
      await thumb(700, -95); await thumb(400, 110);
      const fr = (await p.evaluate(() => window.__f)).filter((x, i, l) => i && x[0] !== l[i - 1][0]), grew = fr.filter((x) => x[0] <= full - rest), drift = Math.max(...grew.map((x) => Math.abs(x[1] - a.bottom)));
      ok(grew.length > 8 && Math.max(...fr.map((x) => x[0])) > full - rest && drift < 1, name + ": a thumb scroll keeps everything under the chart still in every frame it grows (" + grew.length + " frames, " + drift.toFixed(2) + " px at most)");
      // and what is above it moves with the finger, in the same frame (moved by script it lagged: the stutter Tony sent back)
      const lag = Math.max(...fr.map((x) => Math.abs(x[2] - fr[0][2]))), gap = Math.max(...fr.map((x) => Math.abs(x[3] - fr[0][3])));
      ok(lag < 1 && gap < 1, name + ": what is above the chart moves with the finger in every frame, and the card below keeps its distance (" + lag.toFixed(2) + ", " + gap.toFixed(2) + " px at most)");
      // at any speed, both ways: taller with every step down, shorter with every step up, never against the finger
      const walk = await p.evaluate(async () => { const s = document.querySelector("#wt-chart svg"), d = document.querySelector(".wt-foot .wc-dates"), line = document.querySelector("#wt-chart path[data-pts]"), out = []; const at = (y) => new Promise((r) => { scrollTo(0, y); requestAnimationFrame(() => requestAnimationFrame(() => { out.push([y, d.getBoundingClientRect().bottom - s.getBoundingClientRect().top, line.getScreenCTM().d]); r(); })); });
        for (let y = 0; y <= 70; y += 3.5) await at(y); for (const y of [70, 52, 33, 21, 4, 0]) await at(y); return out; });
      const steps = walk.slice(1).map((x, i) => [x[0] - walk[i][0], x[1] - walk[i][1], x[2] - walk[i][2]]);
      ok(steps.every(([y, h, k]) => h * Math.sign(y) > -0.3 && k * Math.sign(y) > -1e-4) && steps.filter(([, h]) => Math.abs(h) > 2).length > 15, name + ": the chart and its line follow the scroll both ways, step by step");
      await to(p, 0);
      await to(p, 30); const by = (await p.locator('[data-range="90"]').boundingBox()).y; await p.click('[data-range="90"]'); await sleep(120);
      const g = await size(p), ay = (await p.locator('[data-range="90"]').boundingBox()).y;
      ok(g.y === 30 && g.h === rest + 30 && Math.abs(ay - by) < 1, name + ": a range tap while grown keeps the scroll, the size and the buttons in place (" + (ay - by).toFixed(1) + " px)");
      // a tap that lands right on a daily dot opens that day, like a tap beside it
      const dt = await p.evaluate(() => { const r = [...document.querySelectorAll("#wt-chart .wc-tip-dot")].slice(5, -5)[20].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await p.touchscreen.tap(dt[0], dt[1]); await sleep(80);
      ok(await p.evaluate(() => document.querySelector("#wt-chart .wc-hi-trend").getAttribute("visibility") === "visible"), name + ": a tap right on a daily dot opens that day");
      // the day being read: its dots stay on the line while the chart shrinks under a scroll
      const hb = await p.locator("#wt-chart .wc-hit").boundingBox(); await p.touchscreen.tap(hb.x + hb.width * 0.6, hb.y + hb.height / 2); await sleep(80);
      const off = () => p.evaluate(() => { const l = document.querySelector("#wt-chart path[data-pts]"), M = l.getScreenCTM(), d = document.querySelector("#wt-chart .wc-hi-trend"), r = d.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        return d.getAttribute("visibility") === "visible" ? Math.min(...JSON.parse(l.getAttribute("data-pts")).map((q) => Math.hypot(M.a * q[1] + M.e - x, M.d * q[2] + M.f - y))) : 999; });
      const o1 = await off(); await to(p, 0); const o2 = await off(); await to(p, 900); const o3 = await off();
      ok(Math.max(o1, o2, o3) < 1.5, name + ": a tapped day's dot stays on the line as the chart shrinks and grows (" + [o1, o2, o3].map((v) => v.toFixed(1)).join(", ") + " px)");
      const end = await to(p, 99999); await p.evaluate(() => document.querySelector('[data-range="30"]').click()); await sleep(200);
      const after = await size(p);
      ok(after.y === end.y && after.h === full, name + ": a redraw at the end of the page keeps the visitor's place (" + end.y + " -> " + after.y + ")");
      await m.ctx.close();
    }
    // What reaches the screen, not what the page says: a finger scrolls while the page's scripts are kept busy, and in the
    // painted frames the trend's end only ever moves with the finger. (Placed by script it rode up with the page for a
    // frame and then stepped back, 1-13 px.) Again without the scroll as the clock (.wc-fit), as in an older browser.
    {
      const m = await member(b, { seed: "established" }), p = m.page, rd = await (await b.newContext()).newPage();
      await p.goto(m.BASE + "/trending-weight-tracker/"); await p.waitForSelector("#wt-chart svg"); await sleep(2400);
      const c = await m.ctx.newCDPSession(p); let sh = []; c.on("Page.screencastFrame", (f) => { sh.push([f.metadata.timestamp, f.data]); c.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
      const end = await p.evaluate(() => { const r = document.querySelector("#wt-chart .wc-end").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await p.evaluate(() => addEventListener("scroll", () => { const t = performance.now(); while (performance.now() - t < 90); }));
      const T = (type, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 195, y }] });
      const drag = async (from, by) => {
        sh = []; await c.send("Page.startScreencast", { format: "jpeg", quality: 90, everyNthFrame: 1 }); await sleep(150);
        await T("touchStart", from); const all = []; for (let i = 1; i <= 60; i++) { all.push(T("touchMove", from + by * i / 60)); await sleep(10); } await Promise.all(all); await T("touchEnd"); await sleep(400); await c.send("Page.stopScreencast");
        // the height of the trend's end dot in each frame: the middle of its cyan in a 3 px column
        const ys = await rd.evaluate(async ([l, x, y]) => { const out = []; for (const d of l) { const im = new Image(); im.src = "data:image/jpeg;base64," + d; await im.decode(); const k = im.width / 390, cv = document.createElement("canvas"); cv.width = 3; cv.height = im.height; const g = cv.getContext("2d"); g.drawImage(im, -Math.round(x * k) + 1, 0);
          const px = g.getImageData(0, 0, 3, im.height).data; let n = 0, sum = 0; for (let r = Math.round((y - 80) * k); r < (y + 40) * k; r++) for (let q = 0; q < 3; q++) { const o = (r * 3 + q) * 4, w = Math.max(0, 110 - Math.abs(px[o] - 131) - Math.abs(px[o + 1] - 229) - Math.abs(px[o + 2] - 246)); n += w; sum += w * r; } out.push(sum / n / k); } return out; }, [sh.sort((u, v) => u[0] - v[0]).map((x) => x[1]), end[0], end[1]]);
        const st = ys.slice(1).map((v, i) => (v - ys[i]) * Math.sign(by)), back = Math.max(0, ...st.map((v) => -v));
        return { frames: st.filter((v) => Math.abs(v) > 0.2).length, moved: Math.abs(ys[ys.length - 1] - ys[0]), back };
      };
      for (const how of ["the scroll as its clock", "drawn by script only"]) {
        if (how !== "the scroll as its clock") await p.addStyleTag({ content: ".wc-fit { animation: none !important; }" });
        await p.evaluate(() => scrollTo(0, 0)); await sleep(400);
        const dn = await drag(640, -76), up = await drag(400, 90);
        ok([dn, up].every((x) => x.moved > 12 && x.frames >= 4 && x.back <= 1), "painted frames, " + how + ", scripts busy: the trend never steps back against the finger (down " + dn.frames + " frames, " + dn.back.toFixed(1) + " px back; up " + up.frames + ", " + up.back.toFixed(1) + " px)");
      }
      await rd.context().close(); await m.ctx.close();
    }
    {
      // coming back to Weight after leaving it scrolled: the kept view, shown until the data is in, fits its card at every
      // scroll place (it was stored grown, and its lower third was cut off by the dates)
      const m = await member(b, { seed: "established" }), p = m.page;
      const fit = () => p.evaluate(() => { const q = (s) => document.querySelector(s), l = q("#wt-chart path[data-pts]"), M = l.getScreenCTM(), top = q("#wt-chart svg").getBoundingClientRect().top, foot = q(".wt-foot").getBoundingClientRect().top; return { held: !!q(".mb-held"), y: scrollY, h: Math.round(foot + 30 - top), off: Math.abs(M.d * +l.dataset.base + M.f - foot) }; });
      await p.goto(m.BASE + "/trending-weight-tracker/"); await p.waitForSelector("#wt-chart svg"); await sleep(2400); await to(p, 90);
      await p.click('.mb-tab[href="/profile/"]'); await p.waitForURL("**/profile/"); await sleep(1800); m.setSlow(1500);
      await p.click('.mb-tab[href="/trending-weight-tracker/"]'); await p.waitForURL("**/trending-weight-tracker/"); await sleep(900);
      const a = await fit(); await to(p, 30); const c = await fit(); m.setSlow(0);
      await p.waitForFunction(() => !document.querySelector(".mb-held"), null, { timeout: 20000 }); await sleep(200); const d = await fit();
      ok(a.held && c.held && a.h === 160 && c.h === 190 && d.h === 190 && Math.max(a.off, c.off, d.off) < 1, "back on Weight while its data loads: the kept chart is whole, grows with the scroll, and the real one takes over at the same size (" + [a, c, d].map((x) => x.h + " px, " + x.off.toFixed(1) + " off").join("; ") + ")");
      // the last card ends as far above "Built by Tony" as on Profile
      const gap = async (u, last) => { await p.goto(m.BASE + u); await sleep(2000); await p.evaluate(() => scrollTo(0, 1e6)); await sleep(300); return p.evaluate((q) => [...document.querySelectorAll(".site-footer .by-name")].pop().getBoundingClientRect().top - [...document.querySelectorAll(q)].pop().getBoundingClientRect().bottom, last); };
      const gw = await gap("/trending-weight-tracker/", ".mb-booklist"), gp = await gap("/profile/", "#profile .mb-page > :last-child");
      ok(Math.abs(gw - gp) < 1, "Weight ends as far above the footer as Profile (" + gw.toFixed(1) + ", " + gp.toFixed(1) + " px)");
      // Forward to Weight left part-scrolled: the cards under the chart come in when the moving card has passed (they waited
      // for its 1.7 s limit, because the box around them, not the cards, lies under the grown chart)
      await m.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
      await p.click("#mb-wcard a.mb-wtop"); await p.waitForURL("**/trending-weight-tracker/"); await sleep(2000); await to(p, 40); await p.goBack(); await sleep(2000); await p.goForward(); await sleep(2200);
      const gl = await p.evaluate(() => window.__BM_GROW_LOG), le = gl.length ? gl[gl.length - 1].ms : 0;
      ok(gl.length > 1 && gl[gl.length - 1].match && le >= 950 && le < 1500, "Forward to Weight at 40 px: the card grows into place and the cards below are in with it (ends at " + le + " ms)");
      ok(!m.errors.length, "back on Weight: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    const m = await member(b, { signedIn: false, reduced: true }), p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await p.waitForSelector("#wt-chart svg"); await sleep(800);
    const a = await size(p), c = await to(p, 300);
    ok(a.h === 140 && c.h === 140, "reduced motion: the chart keeps its size while the page scrolls (" + a.h + ", " + c.h + ")");
    await m.ctx.close();
  }
  {
    // f) who sees what: signed out, a member without Habits, an existing tester, an account not on the Habits list
    const out = await member(b, { signedIn: false }); await out.page.goto(out.BASE + "/profile/"); await sleep(2200);
    ok(!(await out.page.locator(".mb-tabs").count()) && /Sign in|Continue with Google/i.test(await out.page.textContent("#profile")), "signed out: sign-in, no member tabs");
    await out.ctx.close();
    const three = await member(b, { seed: "established", mode: "testers", tester: false }); await three.page.goto(three.BASE + "/habits/"); await sleep(2400);
    const t3 = await three.page.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent).join(","));
    ok(/No access/.test(await three.page.textContent("#habits")) && /Habits isn.t on for this account yet\. It.s open to a small group of testers right now\./.test(await three.page.textContent("#habits")) && !/Habits/.test(t3),
      "mode testers, signed in, not on the testers list: /habits/ says No access with the testers line; tabs " + (t3 || "none"));
    await three.ctx.close();
  }
  {
    // f2) the kill switch (H7): habit_config.mode flipped from everyone to off. A yes is remembered in the tab for at most
    // 5 minutes ({ok, at}), a no never: any page load more than 5 minutes later, or in a new tab, shows no Habits tab
    const tabsOf = async (p) => p.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent).join(","));
    const m = await member(b, { seed: "established", mode: "everyone" }); const p = m.page;
    const key = "bm.habitsOk." + m.sb.uid;
    const t0 = Date.now();
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const cached = await p.evaluate((k) => sessionStorage.getItem(k), key);
    let c = null; try { c = JSON.parse(cached); } catch (e) {}
    ok(/Habits/.test(await tabsOf(p)) && c && c.ok === true && Math.abs(c.at - t0) < 60000 && Object.keys(c).sort().join() === "at,ok", "mode everyone: the Habits tab, and the yes is remembered as {ok, at} " + cached);
    m.setMode("off");
    await m.ctx.clock.setSystemTime(t0 + 60 * 1000);
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    ok(/Habits/.test(await tabsOf(p)), "mode off, the same tab 60 s later: the tab may still show (the remembered yes is under 5 minutes old)");
    await m.ctx.clock.setSystemTime(t0 + 301 * 1000);
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const t301 = await tabsOf(p);
    ok(!/Habits/.test(t301) && t301.length > 0 && await p.evaluate((k) => sessionStorage.getItem(k), key) === null, "mode off, the same tab 301 s later: no Habits tab, and the no isn't remembered (tabs " + t301 + ")");
    await p.goto(m.BASE + "/habits/"); await sleep(2400);
    ok(/Habits isn.t available right now\./.test(await p.textContent("#habits")) && !(await p.$(".hb-daypanel")), "/habits/ on its next load: 'Habits isn’t available right now.'");
    m.setMode("everyone");
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    ok(/Habits/.test(await tabsOf(p)), "mode back to everyone: the very next page load shows the tab again (a no was never cached)");
    await m.ctx.close();
    const fresh = await member(b, { seed: "established", mode: "off" });
    await fresh.page.goto(fresh.BASE + "/profile/"); await sleep(2400);
    const tf = await tabsOf(fresh.page);
    ok(!/Habits/.test(tf) && tf.length > 0, "mode off, a new tab: no Habits tab (tabs " + tf + ")");
    await fresh.ctx.close();
  }
  {
    // g) Habits for an existing tester (H9: Tony's Pixel aura in the members shell): the day panel with Tiny, level, XP
    //    and the week strip, then the lists; instant check-off that moves into Done once, Undo, Progress's character first
    // one habit has a reminder set, so "no push reminders" below proves push-off hides them (with push on, the chip shows)
    const m = await member(b, { seed: () => { const s = habitsSeed(); Object.assign(s.habits[0], { reminder_enabled: true, reminder_time: "08:00:00", reminder_days: 127 }); return s; }, tester: true, slow: 400 }); const p = m.page;
    await p.goto(m.BASE + "/habits/"); await sleep(3200);
    const head = await p.evaluate(() => { const vis = (e) => !!e && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0;
      return { panel: !!document.querySelector(".hb-daypanel #hb-char") && document.querySelectorAll(".hb-daypanel .hb-week .hb-day").length === 7 && !!document.querySelector(".hb-daypanel .hb-xp") && !!document.querySelector(".hb-daypanel .hb-dxp"),
        order: [...document.querySelectorAll("#hb-main .hb-sec h2")].map((x) => x.textContent).join(","), chip: vis(document.querySelector(".mb-titlerow .hb-titlechip")), headChip: vis(document.querySelector(".mb-header .mb-testchip")), brand: !!document.querySelector(".mb-header .brand-mark") }; });
    ok(head.panel, "Today: the Pixel aura panel (Tiny, the XP bar, Daily XP and a seven-day week strip)");
    ok(/^Up next,Done today/.test(head.order) && /Weekly goals/.test(head.order), "Today: " + head.order);
    ok(head.chip && !head.headChip && head.brand, "Habits: the shared header with the wordmark; the TEST marker inline after the title, not in the header");
    const before = m.log.filter((x) => /habit_set_done/.test(x.path)).length;
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(60);
    const instant = await p.evaluate(() => { const r = [...document.querySelectorAll(".hb-row")].find((x) => /Take creatine/.test(x.textContent)); return { pressed: r.querySelector(".hb-check").getAttribute("aria-pressed"), inDone: /Done/.test(r.closest(".hb-list").previousElementSibling.textContent), moving: r.getAnimations().length > 0 }; });
    ok(instant.pressed === "true" && instant.inDone && instant.moving, "check-off shows at once (before the save answers) and the row moves into Done " + JSON.stringify(instant));
    await sleep(1200);
    ok(m.log.filter((x) => /habit_set_done/.test(x.path)).length - before === 1, "one tap, one save");
    const counts = async () => p.evaluate(() => ({ c: document.querySelector(".hb-daypanel .hb-count").textContent.replace(/\s+/g, " ").trim(), xp: (document.querySelector(".hb-daypanel .hb-dxp b") || { textContent: "" }).textContent.trim() }));
    const c1 = await counts();
    ok(c1.c === "2 / 5 done" && /70 \/ 105/.test(c1.xp), "after the check: 2 of 5 done, 70 / 105 daily XP (" + c1.c + ", " + c1.xp + ")");
    ok(await p.locator(".mb-hbundo").count() === 1, "a quick Undo shows above the tabs");
    ok(/\+35 XP/.test(await p.textContent(".mb-hbundo")) && !(await p.locator(".hb-toast:not([hidden])").count()), "one confirmation: the bar shows the +35 XP that tap earned, no separate XP notice");
    await p.click(".mb-hbundo button"); await sleep(1200);
    const c2 = await counts();
    ok(await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").getAttribute("aria-pressed") === "false" && c2.c === "1 / 5 done" && /35 \/ 105/.test(c2.xp), "Undo takes it back: " + c2.c + ", " + c2.xp);
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(1200);
    await p.reload(); await sleep(3200);
    const c3 = await counts();
    ok(c3.c === "2 / 5 done" && /70 \/ 105/.test(c3.xp), "recheck and reload: " + c3.c + ", " + c3.xp);
    ok(!(await p.locator(".hb-chip, .hb-tabs [data-nav=reminders], #hb-main [data-nav=reminders]").count()), "no push reminders in the members beta");
    // a long name: check off, Undo from the bar, check again; the bar keeps Undo whole and the reward goes with Undo
    const long = p.locator(".hb-row", { hasText: "Drink a full glass" });
    await long.locator(".hb-check").click(); await sleep(1300);
    const bar = await p.evaluate(() => { const b = document.querySelector(".mb-hbundo"), n = b.querySelector(".mb-hbundo-n"), u = b.querySelector("button"), r = b.getBoundingClientRect(), ur = u.getBoundingClientRect();
      // (H9: the bar stops 8 px short of the column of row controls still to do, so it never sits on the next check)
      // (and, too narrow for a name worth reading, it shows "Done · +35 XP · UNDO"; the screen reader keeps the full name)
      const col = Math.min(...[...document.querySelectorAll(".hb-list .hb-row:not(.done):not(.skipped) .hb-ctrl")].map((c) => c.getBoundingClientRect().left));
      return { l: Math.round(r.left), r: Math.round(innerWidth - r.right), clear: Math.round(col - r.right), nameHidden: !n.getClientRects().length, sr: (b.querySelector(".hb-sr") || {}).textContent, seen: [...b.children].filter((e) => !e.matches(".hb-sr") && e.getClientRects().length).map((e) => e.innerText.trim()).join(" "), undoIn: ur.right <= r.right && ur.width >= 50, xp: b.textContent, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top - r.bottom }; });
    ok(bar.l === 16 && bar.clear >= 8 && bar.nameHidden && /^Drink a full glass.* done\. $/.test(bar.sr) && /^Done · \+35 XP · UNDO$/i.test(bar.seen) && bar.undoIn && /\+35 XP/.test(bar.xp) && bar.tabs > 0, "long name: 16 px left side, the controls' column clear on the right, \"Done · +35 XP · UNDO\" with the full name left to the screen reader, Undo stays whole, actual XP shown, above the tabs " + JSON.stringify(bar));
    const xpBefore = (await counts()).xp;
    await p.click(".mb-hbundo button"); await sleep(1300);
    const after = await counts();
    ok(!(await p.locator(".mb-hbundo").count()) && !(await p.locator(".hb-toast:not([hidden])").count()) && /70 \/ 105/.test(after.xp) && /105 \/ 105|105/.test(xpBefore), "Undo: the bar and its reward go, daily XP back to " + after.xp);
    await long.locator(".hb-check").click(); await sleep(1300);
    ok(/\+35 XP/.test(await p.textContent(".mb-hbundo")) && /105 \/ 105/.test((await counts()).xp), "checked again: +35 XP once more (" + (await counts()).xp + ")");
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(1200);
    await p.click(".mb-hbseg a[data-nav=progress]"); await sleep(1200);
    const pr = await p.evaluate(() => [...document.querySelectorAll("#hb-main > *")].map((x) => /hb-pgame/.test(x.className) ? "hero" : /hb-statcard/.test(x.className) ? "stats" : /hb-quests/.test(x.className) ? "quests" : "").filter(Boolean).join(","));
    ok(/^hero,.*stats,quests/.test(pr) && !!(await p.$(".hb-pgame #hb-char")) && !!(await p.$(".hb-pgame .hb-counters")), "Progress: the character, level and XP with the counts first, then stats and the quest log (" + pr + ")");
    await p.click(".hb-quest[data-quest]:has-text('Stretch')"); await sleep(400);
    const g = await p.$$eval("#hb-quest .hb-grid .hb-cell", (e) => e.map((x) => x.className.replace("hb-cell ", "")));
    // the open quest's grid: the last 28 days, ending today (cell 27). Stretch started 3 days ago (day(3) in habitsSeed):
    // the days before it are blank, never missed, and no day is ahead; tests h) below pin the clock to set weekdays.
    const firstOn = g.findIndex((x) => x !== "inactive");
    ok(/Stretch/.test(await p.textContent("#hb-quest .hb-h2")) && g.length === 28 && firstOn === 24 && g.slice(0, firstOn).every((x) => x === "inactive") && !g.includes("future"),
      "a habit started 3 days ago: the days before it started are blank (not missed) and the grid ends today (" + g.join(",") + ")");
    await p.click(".mb-addbtn"); await sleep(700);
    ok(await p.locator(".mb-tpl").count() >= 12 && /Move[\s\S]*Fuel[\s\S]*Focus/.test(await p.textContent("#hb-main")), "New habit: Create your own, then Move, Fuel and Focus");
    await p.locator(".mb-tpl", { hasText: "protein" }).click(); await sleep(500);
    ok(/Linked to your saved protein goal|No protein goal on your profile yet/.test(await p.textContent("#hb-main")) && /Hit .* of protein every day/.test(await p.textContent(".mb-hbpreview")), "protein habit: linked to the saved target, with a plain preview of the habit");
    ok(!m.errors.length, "Habits: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  {
    // h) the 28-day grid and "This week" on a pinned clock (the harness's clock(), which moves page.clock and the stand-in's
    //    "today" together), so the weekday never depends on when the suite runs: a Wednesday, a Sunday (the last day of a
    //    Monday-Sunday week: no day ahead in the grid) and a Monday (the first day of a new week), each with a habit started
    //    3 days before, and a habit started on a Sunday seen that Sunday and the Monday after
    const CASES = [["a Wednesday (midweek)", "2026-12-16", -3], ["a Sunday", "2026-12-13", -3], ["a Sunday, the habit started that day", "2026-12-13", 0],
      ["a Monday", "2026-12-14", -3], ["a Monday, the habit started the day before (a Sunday)", "2026-12-14", -1]];
    for (const [label, T, off] of CASES) {
      const start = HL.addDays(T, off), st = HL.addDays(T, -30), ws = HL.weekStart(T), dow = HL.isoDow(T);
      const seed = () => { const s = SEEDS.notToday(), H = (id, name, tpl, icon, cad, from, so) => ({ id, user_id: "U", name, template: tpl, icon, color: "lavender", kind: "binary", unit: null, quick_add: null, cadence: cad, start_date: from, archived_at: null, archived_on: null, reminder_enabled: false, sort_order: so, version: 1 });
        s.habits = [H("h1", "Stretch", "stretch", "star", "daily", start, 1), H("h2", "Train", "train", "dumbbell", "weekly", st, 2)];
        s.habit_revisions = [{ habit_id: "h1", user_id: "U", effective_from: start, target: 1, days: 127 }, { habit_id: "h2", user_id: "U", effective_from: st, target: 3, days: 127 }];
        s.habit_entries = []; s.habit_week_pauses = []; return s; };
      const m = await member(b, { seed, tester: true }); const p = m.page;
      await m.clock(Date.parse(T + "T15:00:00Z"));
      await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(1500);
      // Today: the week strip runs Monday to Sunday with today in it and the days after it this week ahead (none on a Sunday)
      const strip = await p.$$eval(".hb-daypanel .hb-week .hb-day", (e) => e.map((x) => ({ d: x.dataset.d, cur: x.getAttribute("aria-current"), today: x.classList.contains("today"), ahead: x.classList.contains("future") })));
      const wkCard = (await p.textContent(".hb-weekly-main").catch(() => "")).replace(/\s+/g, " ");
      ok(/Sunday|Monday|Wednesday/.test(HL.longDate(T)) && (await p.textContent(".mb-hbdate .mb-dlong")) === HL.longDate(T) && strip.length === 7 && strip[0].d === ws && strip[6].d === HL.addDays(ws, 6) &&
        strip[dow - 1].d === T && strip[dow - 1].cur === "date" && strip[dow - 1].today && strip.filter((x) => x.ahead).length === 7 - dow && strip.slice(dow).every((x) => x.ahead) && /Train/.test(wkCard) && /0 of 3/.test(wkCard),
        "pinned to " + label + ": Today shows " + HL.longDate(T) + ", the strip runs " + ws + " to " + HL.addDays(ws, 6) + " with " + (7 - dow) + " days ahead, and the weekly goal shows 0 of 3 (" + JSON.stringify(strip) + ")");
      await p.click(".mb-hbseg a[data-nav=progress]"); await p.waitForSelector(".hb-quests", { timeout: 5000 }); await sleep(800);
      await p.click(".hb-quest[data-quest]:has-text('Stretch')"); await sleep(400);
      // Progress: the open quest's last 28 days end today (cell 27), not done yet; before the start blank, since then missed
      const g = await p.$$eval("#hb-quest .hb-grid .hb-cell", (e) => e.map((x) => x.className.replace("hb-cell ", "")));
      const sr = await p.$$eval("#hb-quest .hb-grid .hb-cell .hb-sr", (e) => e.map((x) => x.textContent));
      const iT2 = 27, iS2 = iT2 + off;
      ok(/Stretch/.test(await p.textContent("#hb-quest .hb-h2")) && g.length === 28 && sr[iT2].startsWith(HL.longDate(T) + ":") && g[iT2] === "pending" && !g.includes("future"),
        "pinned to " + label + ": the grid's last day is today (" + HL.longDate(T) + "), not done yet (cell " + iT2 + ": " + g[iT2] + ")");
      ok(g.slice(0, iS2).every((x) => x === "inactive") && g.slice(iS2, iT2).every((x) => x === "missed"),
        "pinned to " + label + ": days before " + HL.longDate(start) + " are blank (not missed) and the days since are missed (" + g.join(",") + ")");
      ok(!m.errors.length, "pinned to " + label + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
  }

  console.log("10. Stale data: weigh-ins stopped 60 days ago (the trend holds, no pace, no predictions)");
  {
    const T = require("../assets/js/trend.js"), LBK = T.KG_PER_LB;
    // 30 weigh-ins at -2.1 lb/week, the last one 60 days ago; a lose goal of 198 lb (start 216)
    const rows = []; for (let i = 0; i < 30; i++) rows.push({ id: "s" + i, user_id: "U", logged_on: day(89 - i), weight: +(210 - 2.1 * i / 7).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const want = T.compute(rows.map((r) => ({ date: r.logged_on, kg: r.weight * LBK })), { today: day(59) }).trend / LBK;
    const seed = () => ({ profiles: [SEEDS.established().profiles[0]], saved_results: [], weight_log: rows.map((r) => Object.assign({}, r)) });
    const m = await member(b, { seed }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const st = await p.$$eval(".mb-wtcard .wt-st b", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
    const shown = parseFloat(st[0] || "");
    ok(Math.abs(shown - want) < 0.3 && shown >= 200, `Weight: the trend holds at the last real estimate (${shown} lb, last real ${want.toFixed(2)})`);
    const body = await p.textContent("#tracker");
    ok(/60 days ago/.test(body), "Weight: the latest weigh-in shows its age (60 days ago)");
    ok(!/Goal reached/.test(body) && !/You.ve reached your target/.test(body), "Weight: no false 'Goal reached'");
    ok(st[2] === "—" && /Log a weigh-in to update your pace\./.test(body), `Weight: the pace cell shows '—' and 'Log a weigh-in to update your pace.' (${st[2]})`);
    ok(/Predictions pick up again after your next weigh-in\./.test(body) && !(await p.locator("#wt-proj, .wt-predlist").count()), "Weight: no prediction dates, the predictStale note instead");
    for (const k of ["7D", "30D", "90D", "1Y"]) { await p.locator(".wt-ranges button", { hasText: k }).click(); await sleep(400); }
    ok(!m.errors.length && await p.locator("#wt-chart svg").count() === 1, "every range (7D, 30D, 90D, 1Y) draws with no page errors " + m.errors.join("; "));
    await p.locator(".wt-ranges button", { hasText: "30D" }).click(); await sleep(300);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2400);
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    const wk = await p.textContent(".wt-three div:nth-child(1) dd", { timeout: 3000 }).catch(() => ""), gtx = await p.textContent(".wt-goal", { timeout: 3000 }).catch(() => "");
    ok(wk === "—" && !/You.ve reached your target/.test(gtx), `goal card: '1 week ago' is '—' when stale, not a modelled number (${wk})`);
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const big = (await p.textContent("#mb-wcard .mb-big")).replace(/\s+/g, ""), pace = (await p.textContent("#mb-wcard .mb-pace")).trim();
    ok(Math.abs(parseFloat(big) - shown) < 0.05 && pace === "—" && !/0\.0/.test(pace), `Profile: the same trend (${big}) and pace '—' (${pace}), not 0.0`);
    ok(/Last weigh-in 60 days ago/.test(await p.textContent("#mb-wcard")), "Profile: 'Last weigh-in 60 days ago'");
    await p.click(".mb-tab[href='/trending-weight-tracker/']");
    let gone = false; for (let i = 0; i < 20 && !gone; i++) { await sleep(100); gone = i > 2 && !(await p.locator(".mb-grow").count()); }
    await sleep(400);
    ok(gone && !m.errors.length, "Profile → Weight with motion on: no page errors, the growing card is gone within 2 s " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // maintain: 20 days inside the range, the last weigh-in 10 days ago -> 20 days, not 30
    const rows = []; for (let k = 29; k >= 10; k--) rows.push({ id: "m" + k, user_id: "U", logged_on: day(k), weight: 180, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const seed = () => ({ profiles: [SEEDS.established().profiles[0]].map((x) => Object.assign(x, { goal_mode: "maintain", weight_goal: null, goal_start: null, goal_range_low: 175, goal_range_high: 185 })), saved_results: [], weight_log: rows });
    const m = await member(b, { seed }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2400);
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    const g = await p.textContent(".wt-goal");
    ok(/inside your range for 20 days/.test(g), "maintain: counts the 20 real days, not the 10 days since the last weigh-in (" + (g.match(/for \d+ days/) || [""])[0] + ")");
    // a range high of 1600 lb: an inline message on that field, nothing sent to the database
    await p.click("[data-act=goal-edit]"); await sleep(400);
    const before = m.log.length;
    await p.fill("#wt-hi", "1600"); await p.click(".wt-goal button[type=submit]"); await sleep(800);
    const err = await p.textContent(".wt-goal .pf-err", { timeout: 3000 }).catch(() => ""), inv = await p.getAttribute("#wt-hi", "aria-invalid", { timeout: 3000 }).catch(() => null);
    ok(/between 44 and 1,499 lb/.test(err) && inv === "true" && await p.isVisible(".wt-goal .pf-err").catch(() => false), `goal form, range high 1600: '${err}' on the field (aria-invalid ${inv})`);
    ok(!m.log.slice(before).some((x) => /profiles/.test(x.path) && x.m !== "GET"), "goal form, range high 1600: no profiles write");
    if (!(await p.locator("#wt-hi").count())) { await p.click("[data-act=goal-edit]"); await sleep(400); }
    await p.fill("#wt-hi", "1499.96"); await p.click(".wt-goal button[type=submit]"); await sleep(800);
    ok(!m.log.slice(before).some((x) => /profiles/.test(x.path) && x.m !== "GET"), "goal form, 1499.96 (rounds to 1500.0): still nothing sent");
    if (!(await p.locator("#wt-hi").count())) { await p.click("[data-act=goal-edit]"); await sleep(400); }
    await p.fill("#wt-hi", "186"); await p.click(".wt-goal button[type=submit]"); await sleep(1000);
    ok(m.log.slice(before).some((x) => /profiles/.test(x.path) && x.m !== "GET") && +m.db.profiles[0].goal_range_high === 186, "goal form, 186: saved");
    ok(!m.errors.length, "maintain: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // the trend 0.04 lb above the next milestone: 'Almost there', never '0.0 lb to go'
    const rows = []; for (let k = 19; k >= 0; k--) rows.push({ id: "a" + k, user_id: "U", logged_on: day(k), weight: 200, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const seed = () => ({ profiles: [SEEDS.established().profiles[0]].map((x) => Object.assign(x, { goal_mode: "lose", weight_goal: 190, goal_start: 209.96, milestone_step: 5 })), saved_results: [], weight_log: rows });
    const m = await member(b, { seed }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const body = await p.textContent("#tracker");
    const tg = await p.textContent(".mb-togo", { timeout: 3000 }).catch(() => "");
    ok(/Almost there/.test(tg) && !/0\.0\s*(lb|kg)\s*to go/.test(body), "Weight: 'Almost there', not '0.0 lb to go' (" + tg + ")");
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2400);
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    const togo = await p.textContent(".wt-three div:nth-child(3) dd", { timeout: 3000 }).catch(() => "");
    ok(togo === "Almost there", "goal card: the to-go figure says 'Almost there' (" + togo + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // CSV import: a weight outside the one weight rule (lb 44-1,499.9) is counted as skipped, never dropped silently
    const m = await member(b, { seed: "established" }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    await p.click("[data-act=past-toggle]"); await sleep(400);
    await p.fill("#wt-paste", [day(40) + ", 180", day(41) + ", 2000", day(42) + ", 30", "not a weigh-in"].join("\n"));
    await p.click("[data-act=parse]"); await sleep(500);
    const pv = (await p.textContent(".wt-preview", { timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
    ok(/3 lines couldn.t be read and will be skipped/.test(pv) && /Import 1 weigh-in(?!s)/.test(pv),
      "CSV import: 2,000 lb and 30 lb are counted with the unreadable line (3 skipped, 1 to import): " + (pv.match(/\d+ lines? couldn.t[^.]*|Import \d+ weigh-ins?/g) || []).join(" | "));
    ok(!m.errors.length, "CSV import: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("11. Over 1,000 rows: Supabase answers at most 1,000 rows per request (BMFetchAll pages through)");
  {
    const T = require("../assets/js/trend.js");
    // n daily weigh-ins ending today, trending down from 230 lb to 180 lb (the oldest 1,000 alone end months ago)
    const longLog = (n) => { const w = []; for (let k = n - 1; k >= 0; k--) w.push({ id: "w" + k, user_id: "U", logged_on: day(k), weight: +(180 + 50 * k / n + Math.sin(k) * 0.8).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() }); return w; };
    const num = (s) => parseFloat(String(s).replace(/[^0-9.]/g, ""));
    for (const [n, most] of [[1200, 3], [3650, 5]]) {
      const m = await member(b, { seed: () => { const s = SEEDS.established(); s.weight_log = longLog(n); return s; }, maxRows: 1000 }); const p = m.page;
      const r = T.compute(m.db.weight_log.map((w) => ({ date: w.logged_on, kg: w.weight * T.KG_PER_LB })), { today: today() });
      const want = Math.round(r.trend / T.KG_PER_LB * 10) / 10;
      await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
      const gets = m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/weight_log");
      ok(gets.length >= 2 && gets.length <= most && gets.every((x) => /order=logged_on\.asc/.test(x.q) && /limit=1000/.test(x.q) && !/offset=/.test(x.q)), n + " weigh-ins: the Weight tab reads them in " + gets.length + " keyset pages (at most " + most + ")");
      ok(/logged today/.test(await p.textContent(".mb-loggedtop").catch(() => "")), n + " weigh-ins: the Weight tab says logged today");
      const trk = num(await p.textContent(".mb-wtcard .wt-st b").catch(() => ""));
      ok(trk === want, n + " weigh-ins: the Weight tab's trend is the trend over all " + n + " (" + want + " lb), saw " + trk);
      await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2200);
      ok((await p.getAttribute(".mb-book [data-act=edit][data-date]", "data-date").catch(() => null)) === today(), n + " weigh-ins: the logbook's first row is today");
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      const prof = num(await p.textContent("#mb-wcard .mb-big").catch(() => ""));
      ok(prof === trk && /logged today/.test(await p.textContent(".mb-logged").catch(() => "")), n + " weigh-ins: Profile shows the same trend (" + prof + ") and logged today");
      ok(!m.errors.length, n + " weigh-ins: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // saved results: the database keeps at most 1,000 per account; one request of 1,000 shows the note
    const results = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(Object.assign(R.tdee(i % 300), { id: "r-many-" + i, calculated_at: new Date(Date.now() - i * 3600000).toISOString() })); return out; };
    for (const [n, note] of [[1200, true], [999, false]]) {
      const m = await member(b, { seed: () => { const s = SEEDS.established(); s.saved_results = results(n); return s; }, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=results"); await sleep(2600);
      const reads = m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/saved_results" && /select=id%2Ccalculator|select=id,calculator/.test(x.q));   // the History list (not the latest-TDEE lookup)
      ok(reads.length >= 1 && reads.every((x) => /offset=0/.test(x.q) && /limit=1000/.test(x.q)), n + " saved results: read once with .range(0, 999) (" + (reads[0] ? decodeURIComponent(reads[0].q).slice(0, 110) : "no read") + ")");
      const shown = await p.locator(".pf-capnote").count() ? (await p.textContent(".pf-capnote")).trim() : "";
      ok(note ? shown === "Showing your latest 1,000 saved results." : shown === "", n + " saved results: " + (note ? "the note says 'Showing your latest 1,000 saved results.'" : "no note") + (shown ? " (" + shown + ")" : ""));
      ok(await p.locator(".mb-row[data-res]").count() === Math.min(n, 1000), n + " saved results: History lists " + Math.min(n, 1000));
      ok(!m.errors.length, n + " saved results: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // exactly 1,000 (the cap): the note shows; after deleting one, the refill returns 999 (all there is), so the note goes
    {
      const m = await member(b, { seed: () => { const s = SEEDS.established(); s.saved_results = results(1000); return s; }, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=results"); await sleep(2600);
      ok(await p.locator(".pf-capnote").count() === 1, "1,000 saved results: the note shows");
      await p.click(".mb-row[data-res]"); await sleep(400);
      await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await sleep(1100);
      const left = await p.locator(".mb-row[data-res]").count(), note = await p.locator(".pf-capnote").count();
      ok(left === 999 && note === 0, "after deleting one of 1,000 saved results: 999 listed and no 'Showing your latest 1,000' note (" + left + " listed, " + note + " note)");
      ok(!m.errors.length, "delete at the cap: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // 1,200 on the server (more than one read returns): deleting keeps the note and refills the window to the newest 1,000
    {
      const m = await member(b, { seed: () => { const s = SEEDS.established(); s.saved_results = results(1200); return s; }, maxRows: 1000, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=results"); await sleep(2600);
      const list = () => p.locator(".mb-row[data-res]").evaluateAll((els) => els.map((e) => e.getAttribute("data-res")));
      const gone = [];
      for (let k = 0; k < 2; k++) {
        const id = (await list())[0]; gone.push(id);
        await p.click('.mb-row[data-res="' + id + '"]'); await sleep(400);
        await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await sleep(1300);
      }
      // one more from a stat's history sheet on the home view (the same refill)
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      for (const h of await p.locator("[data-hist]").evaluateAll((els) => els.map((e) => e.getAttribute("data-hist")))) {
        await p.click(`[data-hist="${h}"]`); await sleep(500);
        const rid = await p.getAttribute('#pf-sheet li[data-id^="r:"] [data-act=del]', "data-id").catch(() => null);
        if (!rid) { await p.keyboard.press("Escape"); await sleep(300); continue; }
        await p.click('#pf-sheet [data-act=del][data-id="' + rid + '"]'); await sleep(200);
        await p.click('#pf-sheet [data-act=del-yes][data-id="' + rid + '"]'); await sleep(1300);
        gone.push(rid.slice(2)); break;
      }
      ok(gone.length === 3, "1,200 saved results: deleted two in History and one in a history sheet (" + gone.join(", ") + ")");
      await p.goto(m.BASE + "/profile/?view=results"); await sleep(2400);
      const after = await list(), want = m.db.saved_results.slice().sort((x, y) => y.calculated_at.localeCompare(x.calculated_at)).slice(0, 1000).map((r) => r.id);
      ok(m.db.saved_results.length === 1197 && gone.every((id) => !m.db.saved_results.some((r) => r.id === id)), "1,200 saved results: the three are deleted on the server (" + m.db.saved_results.length + " left)");
      ok(await p.locator(".pf-capnote").count() === 1, "1,200 saved results, after deleting three and reloading: the note shows");
      ok(JSON.stringify(after) === JSON.stringify(want), "after reloading: the newest 1,000 of what is left, newest first (" + after.length + " listed)");
      // and without a reload: the window refills in place after each delete
      await p.click(".mb-row[data-res]"); await sleep(400);
      await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await sleep(1500);
      const live = await list(), want2 = m.db.saved_results.slice().sort((x, y) => y.calculated_at.localeCompare(x.calculated_at)).slice(0, 1000).map((r) => r.id);
      ok(await p.locator(".pf-capnote").count() === 1, "after a fourth delete in History (1,196 on the server): the note stays");
      ok(live.length === 1000 && new Set(live).size === 1000 && JSON.stringify(live) === JSON.stringify(want2) && !live.includes(after[0]),
        "after the fourth delete: the list refills to 1,000 in place, no duplicate, newest first, the deleted one gone (" + live.length + " listed, " + new Set(live).size + " distinct)");
      ok(!m.errors.length, "delete beyond the cap: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
  }

  console.log("12. One weight rule, one date bound, and words that match the failure (W2: weight-validate.js, sb-errors.js)");
  const VALIDATION = "That weight or date can’t be saved. Check it and try again.", FUTURE = "That date is in the future. Pick today or earlier.";
  const posts = (m) => m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log");
  const sheetErr = async (p) => ((await p.locator("dialog.mb-sheet[open] .mb-err:not([hidden])").count()) ? (await p.textContent("dialog.mb-sheet[open] .mb-err")).trim() : "");
  {
    // a) the sheet: a value that rounds to 1500.0 gets the range words and never leaves the page; 44.0 lb is saved
    const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "1499.96"); await submitLog(p); await sleep(700);
    const msg = await sheetErr(p), inv = await p.getAttribute("dialog.mb-sheet[open] input[name=w]", "aria-invalid"), desc = await p.getAttribute("dialog.mb-sheet[open] input[name=w]", "aria-describedby");
    ok(msg === "Enter a weight between 44 and 1,499 lb." && !posts(m).length, "sheet, 1499.96 lb: '" + msg + "' and no POST (" + posts(m).length + ")");
    ok(inv === "true" && desc === "mb-logerr" && (await p.getAttribute("dialog.mb-sheet[open] .mb-err", "id")) === "mb-logerr", "sheet, 1499.96 lb: the field is aria-invalid and described by the message");
    await p.fill("dialog.mb-sheet[open] input[name=w]", "43.9"); await submitLog(p); await sleep(500);
    ok(!posts(m).length && /between 44 and 1,499 lb/.test(await sheetErr(p)), "sheet, 43.9 lb: range words, no POST");
    await p.click("dialog.mb-sheet[open] [data-u=kg]"); await p.fill("dialog.mb-sheet[open] input[name=w]", "700.1"); await submitLog(p); await sleep(500);
    ok(!posts(m).length && (await sheetErr(p)) === "Enter a weight between 20 and 700 kg.", "sheet, 700.1 kg: the kg range words, no POST");
    await p.click("dialog.mb-sheet[open] [data-u=lb]"); await p.fill("dialog.mb-sheet[open] input[name=w]", "44.0"); await submitLog(p); await sleep(500);
    // 44.0 lb is far below this account's trend (about 205 lb): the plausibility prompt asks once, the second tap saves
    ok(!posts(m).length && /Save anyway/.test(await p.textContent("dialog.mb-sheet[open] button[type=submit]")), "sheet, 44.0 lb against a 205 lb trend: 'Save anyway' first, no POST yet");
    await submitLog(p); await sleep(1200);
    const row = rowsFor(m.db, today())[0];
    ok(posts(m).length === 1 && row && +row.weight === 44 && row.unit === "lb", "sheet, 44.0 lb: saved as 44 lb (" + JSON.stringify(row && { w: row.weight, u: row.unit }) + ")");
    ok(!m.errors.length, "range checks: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // b) the database refuses: its check (23514) and its future-date guard get their own words, not "check your connection"
    for (const [body, want, label] of [
      [{ code: "23514", message: "new row for relation \"weight_log\" violates check constraint \"weight_log_weight_check\"", details: null, hint: null }, VALIDATION, "a check constraint (23514)"],
      [{ code: "23514", message: "logged_on is in the future", details: null, hint: "logged_on_future" }, FUTURE, "the future-date guard (hint logged_on_future)"],
      [{ code: "21000", message: "ON CONFLICT DO UPDATE command cannot affect row a second time", details: null, hint: null }, VALIDATION, "a date twice in one write (21000)"]]) {
      const m = await member(b, { seed: "notToday", fail: { "weight_log:POST": { count: 1, status: 400, body } } }); const p = m.page;
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6"); await submitLog(p); await sleep(1100);
      const msg = await sheetErr(p);
      ok(msg === want, "sheet, " + label + ": '" + msg + "'");
      ok(!/connection|constraint|relation|ON CONFLICT/i.test(msg), "sheet, " + label + ": no connection words and no server text");
      ok(!/Try again/i.test(await p.textContent("dialog.mb-sheet[open] button[type=submit]")), "sheet, " + label + ": the button doesn't offer 'Try again' for a value the database would refuse again");
      await m.ctx.close();
    }
    // a lost connection still says so
    const m = await member(b, { seed: "notToday", fail: { "weight_log:POST": { count: 1, status: 503, body: { message: "down" } } } }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6"); await submitLog(p); await sleep(1100);
    ok(/Check your connection/.test(await sheetErr(p)), "sheet, 503: the connection words stay (" + (await sheetErr(p)) + ")");
    await m.ctx.close();
  }
  {
    // c) Delete refused by the database: its words, and the entry is still there
    const m = await member(b, { seed: "established", fail: { "weight_log:DELETE": { count: 1, status: 400, body: { code: "22P02", message: "invalid input syntax for type date", details: null, hint: null } } } }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p); await p.click("dialog.mb-sheet[open] [data-act=del]"); await p.click("dialog.mb-sheet[open] [data-act=del]"); await sleep(1100);
    ok((await sheetErr(p)) === VALIDATION && rowsFor(m.db, today()).length === 1, "sheet Delete refused (22P02): '" + (await sheetErr(p)) + "', entry kept");
    await m.ctx.close();
  }
  {
    // d) the tracker's own past rows, signed in (Logbook > Import previous weigh-ins): the future-date guard's words in the toast
    const m = await member(b, { seed: "notToday", fail: { "weight_log:POST": { count: 1, status: 400, body: { code: "23514", message: "violates check constraint", hint: "logged_on_future" } } } }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2600);
    await p.click("[data-act=past-toggle]"); await sleep(400);
    const row = p.locator("form[data-form=past] .wt-pastrow").first();
    await row.locator("input[type=date]").fill(day(50)); await row.locator("input").nth(1).fill("209.1");
    await p.click("form[data-form=past] button[type=submit]"); await sleep(1100);
    const t = (await p.textContent(".bm-toast")).trim();
    ok(t === FUTURE && !rowsFor(m.db, day(50)).length, "tracker past rows, future-date guard: toast '" + t + "', nothing saved");
    ok(!m.errors.length, "tracker past rows: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // e) the local log form and past rows (signed out, saved on this device): the same rule, said, and nothing dropped
    const local = [{ date: day(3), weight: 210, unit: "lb", note: "", tags: [], edited: new Date().toISOString() }];
    const m = await member(b, { signedIn: false, local, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    if (!(await p.locator("#wt-weight").count())) { await p.click("[data-act=log-open]"); await sleep(400); }
    const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]"));
    const logErr = async () => (await p.textContent("form[data-form=log] .pf-err")).trim();
    await p.fill("#wt-weight", "1500"); await p.click("form[data-form=log] button[type=submit]"); await sleep(400);
    ok((await logErr()) === "Enter a weight between 44 and 1,499 lb." && (await p.getAttribute("#wt-weight", "aria-invalid")) === "true", "local log form, 1500 lb: range words, field marked invalid");
    await p.fill("#wt-weight", ""); await p.click("form[data-form=log] button[type=submit]"); await sleep(300);
    ok((await logErr()) === "Set your weight first.", "local log form, empty: 'Set your weight first.'");
    await p.fill("#wt-weight", "182.4"); await p.fill("#wt-date", "1999-12-31"); await p.click("form[data-form=log] button[type=submit]"); await sleep(400);
    ok((await logErr()) === VALIDATION && (await stored()).length === 1, "local log form, 1999-12-31: '" + (await logErr()) + "', nothing saved");
    // past rows: one good row and one out-of-range row -> the bad row is named, every value stays, nothing is saved
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    const rows = p.locator("form[data-form=past] .wt-pastrow");
    await rows.nth(0).locator("input[type=date]").fill(day(5)); await rows.nth(0).locator("input").nth(1).fill("208.2");
    await rows.nth(1).locator("input[type=date]").fill(day(6)); await rows.nth(1).locator("input").nth(1).fill("2000");
    await p.click("form[data-form=past] button[type=submit]"); await sleep(500);
    const pe = (await p.textContent("form[data-form=past] .pf-err")).trim();
    ok(pe === "Row 2: pick a date on or before today and a weight between 44 and 1,499 lb.", "past rows, row 2 at 2000 lb: '" + pe + "'");
    ok((await rows.nth(0).locator("input").nth(1).inputValue()) === "208.2" && (await rows.nth(1).locator("input").nth(1).inputValue()) === "2000" && (await stored()).length === 1,
      "past rows: every typed value stays and nothing is saved");
    ok((await rows.nth(1).locator("input").nth(1).getAttribute("aria-invalid")) === "true" && !(await rows.nth(0).locator("input").nth(1).getAttribute("aria-invalid")), "past rows: only the bad field is marked invalid");
    await rows.nth(1).locator("input").nth(1).fill("207.9"); await p.click("form[data-form=past] button[type=submit]"); await sleep(700);
    const after = await stored();
    ok(after.length === 3 && after.some((e) => e.date === day(6) && e.weight === 207.9), "past rows fixed: both saved (" + after.length + " on this device)");
    // all rows empty: said, not silent
    await p.evaluate(() => { const d = document.querySelector("details.wt-past"); if (d) d.open = true; });
    await p.click("form[data-form=past] button[type=submit]"); await sleep(300);
    ok((await p.textContent("form[data-form=past] .pf-err")).trim() === "Enter a weight.", "past rows, all empty: 'Enter a weight.' (was silent)");
    ok(!m.errors.length, "local forms: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // f) the sheet's date bound: a day before 2000-01-01 (the database's own floor) is said on the page and never sent
    const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await openLog(p);
    await p.fill("dialog.mb-sheet[open] input[name=date]", "1999-12-31"); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6");
    await submitLog(p); await sleep(900);
    const msg = await sheetErr(p);
    ok(msg === VALIDATION && !posts(m).length && !rowsFor(m.db, "1999-12-31").length, "sheet, 1999-12-31: '" + msg + "' and no POST (" + posts(m).length + ")");
    await p.fill("dialog.mb-sheet[open] input[name=date]", today()); await submitLog(p); await sleep(1200);
    ok(posts(m).length === 1 && rowsFor(m.db, today()).length === 1, "sheet, the same weigh-in dated today: saved");
    ok(!m.errors.length, "sheet date bound: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // g) the goal form, signed in: only the database's number checks get the range words; another refusal gets the
    //    weight validation words, and a lost connection keeps 'try again' (never range words for a non-number failure)
    const rows = []; for (let k = 29; k >= 10; k--) rows.push({ id: "g" + k, user_id: "U", logged_on: day(k), weight: 180, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const seed = () => ({ profiles: [SEEDS.established().profiles[0]].map((x) => Object.assign(x, { goal_mode: "maintain", weight_goal: null, goal_start: null, goal_range_low: 175, goal_range_high: 185 })), saved_results: [], weight_log: rows });
    const m = await member(b, { seed }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2400);
    await p.click("[data-act=goal-cancel]"); await sleep(500);
    const goalErr = async (body, label) => {
      if (!(await p.locator("#wt-hi").count())) { await p.click("[data-act=goal-edit]"); await sleep(400); }
      m.setFail({ "profiles:POST": { count: 1, status: body.status, body: body.json } });
      await p.fill("#wt-hi", "186"); await p.click(".wt-goal button[type=submit]"); await sleep(1000);
      return (await p.textContent(".wt-goal .pf-err", { timeout: 3000 }).catch(() => "")).trim();
    };
    const C = await p.evaluate(() => ({ range: window.BM_WEIGHT_COPY.rangeBad, val: window.BM_WEIGHT_COPY.errValidation, failed: window.BM_WEIGHT_COPY.saveFailed }));
    let t = await goalErr({ status: 400, json: { code: "23514", message: "new row for relation \"profiles\" violates check constraint", details: null, hint: null } });
    ok(t === C.range, "goal form, a check constraint (23514): the range words ('" + t + "')");
    t = await goalErr({ status: 400, json: { code: "PGRST204", message: "Could not find the 'goal_range_low' column of 'profiles' in the schema cache", details: null, hint: null } });
    ok(t === C.val && !/between|lower than/.test(t), "goal form, another 4xx (PGRST204): the weight validation words, not range words ('" + t + "')");
    t = await goalErr({ status: 503, json: { message: "down" } });
    ok(t === C.failed, "goal form, 503: '" + t + "'");
    ok(+m.db.profiles[0].goal_range_high === 185, "goal form: nothing was saved by the refused writes");
    ok(!m.errors.length, "goal form errors: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("13. Import (W5): the date and weight rules on every path, #hk needs a tap, partial saves, progress and Cancel");
  {
    const posts = (m) => m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log");
    const openImport = async (p) => { await p.goto(BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400); await p.click("[data-act=past-toggle]"); await sleep(400); };
    const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })();
    const dmy = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);

    // a) day-first paste: two real days and 31 April (no such day). The dates decide day-first by themselves.
    {
      const m = await member(b, { seed: "established", constraints: dbRules }); const p = m.page;
      await openImport(p);
      const d1 = day(60), d2 = day(61);
      await p.fill("#wt-paste", [dmy(d1) + ", 180.2", dmy(d2) + ", 180.6", "31/04/2026, 181"].filter((l) => l).join("\n"));
      await p.click("[data-act=parse]"); await sleep(500);
      const pv = (await p.textContent(".wt-preview", { timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
      const rows = await p.locator(".wt-preview .wt-table tr").count();
      ok(rows === 2 && /1 line [^.]*skipped/.test(pv) && /Import 2 weigh-ins/.test(pv), "day-first paste: 2 rows previewed and '1 line … skipped' (" + rows + " rows; " + (pv.match(/1 line[^.]*\./) || [""])[0] + ")");
      await p.click("[data-act=import]", { timeout: 3000 }).catch(() => {}); await sleep(1500);
      const sent = posts(m).map((x) => JSON.parse(x.body || "[]")).flat();
      ok(sent.length === 2 && sent.every((r) => realDay(r.logged_on) && r.logged_on >= "2000-01-01" && r.logged_on <= today()) && sent.map((r) => r.logged_on).sort().join() === [d2, d1].sort().join(),
        "day-first paste: the POST carries only the 2 real days (" + sent.map((r) => r.logged_on).join(", ") + ")");
      ok(m.db.weight_log.filter((w) => w.logged_on === d1 || w.logged_on === d2).length === 2, "day-first paste: both saved (the database's rules accepted the request)");
      ok(!m.errors.length, "day-first paste: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // b) every date the database would refuse is held back and counted; a year-less date is never read as 2001
    {
      const m = await member(b, { seed: "established", constraints: dbRules }); const p = m.page;
      await openImport(p);
      await p.fill("#wt-paste", [day(50) + ", 180", "1999-12-31, 180", "12/31, 181", tomorrow + ", 182", "2026-02-29, 183", "March 4, 184"].join("\n"));
      await p.click("[data-act=parse]"); await sleep(500);
      const pv = (await p.textContent(".wt-preview", { timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
      ok(/Import 1 weigh-in(?!s)/.test(pv) && /3 lines have a date before 2000, in the future or that doesn.t exist/.test(pv) && /2 lines couldn.t be read/.test(pv),
        "1999, tomorrow and 2026-02-29 counted as refused dates; '12/31' and 'March 4' (no year) as unreadable; 1 to import (" + (pv.match(/\d+ lines?[^.]*\.|Import \d+ weigh-ins?/g) || []).join(" | ") + ")");
      await p.click("[data-act=import]", { timeout: 3000 }).catch(() => {}); await sleep(1500);
      const sent = posts(m).map((x) => JSON.parse(x.body || "[]")).flat();
      ok(sent.length === 1 && sent[0].logged_on === day(50) && !m.db.weight_log.some((w) => /^(1999|2001)-/.test(w.logged_on) || w.logged_on > today()), "only " + day(50) + " is sent; nothing in 1999, 2001 or the future reaches the database");
      // nothing left to import: the lines left out are still counted under 'No weigh-ins found', and there is no Import
      if (!(await p.locator("#wt-paste").count())) { await p.click("[data-act=past-toggle]").catch(() => {}); await sleep(300); }
      await p.fill("#wt-paste", ["1999-12-31, 180", tomorrow + ", 181", "March 2026, 182", "2026-03, 183"].join("\n"));
      await p.click("[data-act=parse]"); await sleep(500);
      const tx = (await p.textContent("details.wt-past", { timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
      ok(/No weigh-ins found/.test(tx) && /2 lines have a date before 2000, in the future or that doesn.t exist/.test(tx) && /2 lines couldn.t be read/.test(tx) && !(await p.locator("[data-act=import]").count()),
        "every line left out: 'No weigh-ins found' still counts the 2 refused dates and the 2 lines with no day ('March 2026', '2026-03'), and offers no Import (" + (tx.match(/No weigh-ins[^.]*\.|\d+ lines?[^.]*\./g) || []).join(" | ") + ")");
      ok(posts(m).length === 1 && !m.errors.length, "nothing left to import: no further POST, no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // c) 1,200 rows, the second 500-row part fails: the first 500 show, the message says so, a retry finishes; a
    //    double tap sends nothing extra; the progress count shows while saving
    {
      const m = await member(b, { seed: "empty", constraints: dbRules }); const p = m.page;
      await openImport(p);
      const lines = []; for (let k = 1300; k > 100; k--) lines.push(day(k) + ", " + (200 - k / 100).toFixed(1));
      await p.fill("#wt-paste", lines.join("\n"));
      await p.click("[data-act=parse]"); await sleep(600);
      ok(/Import 1200 weigh-ins/.test(await p.textContent(".wt-preview", { timeout: 3000 }).catch(() => "")), "1,200 lines previewed");
      m.setFail({ "weight_log:POST": { skip: 1, fail: 1 } }); m.setSlow(700);
      const box = (await p.locator("[data-act=import]").boundingBox({ timeout: 3000 }).catch(() => null)) || { x: 0, y: 0, width: 0, height: 0 };
      await p.click("[data-act=import]", { timeout: 3000 }).catch(() => {}); await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);   // two taps in a row
      await sleep(250);
      const prog = (await p.textContent(".wt-impprog", { timeout: 2000 }).catch(() => "")).trim();
      const st = await p.evaluate(() => { const b = document.querySelector("[data-act=import]"); if (!b) return false; const dis = b.disabled; b.disabled = false; b.click(); return dis; });   // and a tap that gets past the disabled button
      ok(/^Importing… 0 of 1,200$/.test(prog) && st, "while saving: '" + prog + "' and the Import button is disabled");
      await sleep(900);
      const prog2 = (await p.textContent(".wt-impprog", { timeout: 2000 }).catch(() => "")).trim();
      ok(/^Importing… 500 of 1,200$/.test(prog2), "after the first part: '" + prog2 + "'");
      await p.waitForFunction(() => !document.querySelector(".wt-impprog"), null, { timeout: 8000 }).catch(() => {});
      const toast = (await p.textContent(".bm-toast", { timeout: 2000 }).catch(() => "")).trim();
      const shown = await p.evaluate(() => window.BMWeightStore.entries.length);
      ok(posts(m).length === 2, "the double tap and the forced tap sent nothing extra: 2 POSTs (part 1 saved, part 2 failed), no part 3 (" + posts(m).length + ")");
      ok(/Saved 500 of 1,200\. Try again to finish\./.test(toast) && m.db.weight_log.length === 500 && shown === 500,
        "part 2 fails: '" + toast + "'; the database has " + m.db.weight_log.length + " and the screen holds " + shown);
      ok(await p.locator(".mb-book [data-act=edit][data-date]").count() > 0 && !/No weigh-ins yet/.test(await p.textContent("#tracker")), "the logbook shows the 500 saved weigh-ins");
      ok((await p.textContent(".wt-impnote", { timeout: 3000 }).catch(() => "")).trim() === "Saved 500 of 1,200. Try again to finish.", "the same words stay under the preview after the toast goes");
      ok(!(await p.locator("[data-act=import]").isDisabled({ timeout: 3000 }).catch(() => true)) && /Import 1200 weigh-ins/.test(await p.textContent(".wt-preview", { timeout: 3000 }).catch(() => "")), "the preview stays, Import is enabled again for the retry");
      m.setFail({}); m.setSlow(0);
      const before = posts(m).length;
      await p.click("[data-act=import]", { timeout: 3000 }).catch(() => {}); await sleep(2500);
      const shown2 = await p.evaluate(() => window.BMWeightStore.entries.length);
      ok(m.db.weight_log.length === 1200 && shown2 === 1200 && posts(m).length - before === 3 && !(await p.locator(".wt-preview").count()), "the retry finishes: 1,200 in the database and on screen, 3 parts sent, the preview closes");
      ok(!m.errors.length, "1,200 rows: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // d) Cancel while saving: stops after the part being sent; what was saved shows
    {
      const m = await member(b, { seed: "empty", constraints: dbRules }); const p = m.page;
      await openImport(p);
      const lines = []; for (let k = 1300; k > 100; k--) lines.push(day(k) + ", 190");
      await p.fill("#wt-paste", lines.join("\n")); await p.click("[data-act=parse]"); await sleep(600);
      m.setSlow(800);
      await p.click("[data-act=import]", { timeout: 3000 }).catch(() => {}); await sleep(200);
      await p.click("[data-act=import-cancel]", { timeout: 3000 }).catch(() => {});
      await p.waitForFunction(() => !document.querySelector(".wt-impprog"), null, { timeout: 8000 }).catch(() => {});
      const toast = (await p.textContent(".bm-toast", { timeout: 2000 }).catch(() => "")).trim();
      const shown = await p.evaluate(() => window.BMWeightStore.entries.length);
      ok(posts(m).length === 1 && m.db.weight_log.length === 500 && shown === 500 && /Saved 500 of 1,200/.test(toast), "Cancel while saving: 1 part sent, 500 saved and shown ('" + toast + "')");
      await m.ctx.close();
    }
    // e) keyboard: Tab reaches the file input, Enter and Space open the chooser; the paste box has a label
    {
      const m = await member(b, { seed: "established" }); const p = m.page;
      await openImport(p);
      await p.focus("form[data-form=past] button[type=submit]");
      await p.keyboard.press("Tab");
      ok(await p.evaluate(() => document.activeElement && document.activeElement.id) === "wt-file", "Tab from 'Save these' reaches the file input");
      const ring = await p.evaluate(() => { const s = getComputedStyle(document.querySelector(".wt-file")); return s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor; });
      ok(ring === "solid 3px rgb(29, 27, 46)", "the 'Choose a file' label shows a 3px Midnight Ink ring while the input has focus (" + ring + ")");
      // Enter: headless Chromium opens a file chooser on Enter only some of the time, even for a bare <input type=file>
      // on an empty page, so the check is that Enter reaches the focused, enabled native file input and nothing on the
      // page cancels its default action (the browser's own behaviour then opens the chooser). Space is checked end to end.
      await p.evaluate(() => { window.__enter = null; window.addEventListener("keydown", (e) => { if (e.key === "Enter") window.__enter = { target: e.target.id, type: e.target.type, disabled: !!e.target.disabled, prevented: e.defaultPrevented }; }); });
      // a chooser Enter did open is answered with no files (a change with nothing chosen, which the page ignores), so it is
      // closed before Space is pressed
      const enterChooser = p.waitForEvent("filechooser", { timeout: 300 }).then((fc) => fc.setFiles([]).then(() => true), () => false);
      await p.keyboard.press("Enter"); await enterChooser;
      const en = await p.evaluate(() => window.__enter);
      ok(!!en && en.target === "wt-file" && en.type === "file" && !en.disabled && !en.prevented, "Enter on the focused file input reaches it and nothing on the page cancels it (" + JSON.stringify(en) + ")");
      await p.evaluate(() => { const f = document.getElementById("wt-file"); if (f && document.activeElement !== f) f.focus(); });
      {
        const fc = p.waitForEvent("filechooser", { timeout: 3000 }).then(() => true, () => false);
        await p.keyboard.press("Space");
        ok(await fc, "Space on the focused file input opens the file chooser");
      }
      ok(await p.getByLabel("or paste it here").count() === 1 && await p.getByLabel("or paste it here").getAttribute("id") === "wt-paste", "the paste box is labelled 'or paste it here'");
      await p.fill("#wt-paste", "03/04/2026, 180\n05/04/2026, 181"); await p.click("[data-act=parse]"); await sleep(400);
      const groups = await p.$$eval(".wt-preview [role=group]", (gs) => gs.map((g) => g.getAttribute("aria-label") || (document.getElementById(g.getAttribute("aria-labelledby")) || {}).textContent));
      ok(groups.join(" | ") === "These weights are in | Date order", "the unit and date-order groups are named (" + groups.join(" | ") + ")");
      await m.ctx.close();
    }
    // f) Apple Health off (HK_LINK empty, D33): no card and no Sync button on an iPhone, and a #hk= link writes nothing
    const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
    {
      const m = await member(b, { seed: "established", signedIn: false, ua: IPHONE, local: [{ date: day(3), weight: 181, unit: "lb", note: "", tags: [] }] }); const p = m.page;
      await p.addInitScript(() => localStorage.setItem("bm.hk", JSON.stringify({ on: true, last: Date.now() })));
      await p.goto(BASE + "/trending-weight-tracker/"); await sleep(2400);
      ok(await p.locator(".wt-log").count() > 0 && !(await p.locator(".wt-hkcard").count()) && !(await p.locator(".wt-syncbtn").count()), "iPhone, browser-only: no 'Connect Apple Health' card and no Sync button");
      await m.ctx.close();
    }
    {
      const m = await member(b, { seed: "established", ua: IPHONE, constraints: dbRules }); const p = m.page;
      const n0 = m.db.weight_log.length;
      await p.goto(BASE + "/trending-weight-tracker/#hk=" + day(4) + "|350|lb"); await sleep(2600);
      await p.evaluate((d) => { location.hash = "hk=" + d + "|351|lb"; }, day(13)); await sleep(1200);   // and while the page is open
      ok(!posts(m).length && m.db.weight_log.length === n0 && !m.db.weight_log.some((w) => +w.weight >= 350), "a #hk= link (on arrival and while open) sends no weight_log POST and adds nothing");
      ok(!/#hk=/.test(p.url()) && !(await p.locator("dialog.mb-sheet[open]").count()) && await p.evaluate(() => sessionStorage.getItem("bm.hk.in")) === null, "the address loses '#hk=', no sheet opens, nothing is left in sessionStorage");
      ok(!m.errors.length, "#hk off: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // g) Apple Health on (HK_LINK set, as if Tony built the Shortcut): the #hk= link opens a preview; Cancel saves
    //    nothing, Save sends only the valid rows
    {
      const m = await member(b, { seed: "established", ua: IPHONE, constraints: dbRules }); const p = m.page;
      await m.ctx.route("**/assets/js/weight-tracker.js", async (route) => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()).replace('HK_LINK = ""', 'HK_LINK = "https://www.icloud.com/shortcuts/test"') }); });
      const n0 = m.db.weight_log.length, hk = [day(4) + "T07:10|181.2|lb", day(13) + "T07:00|82.4|kg", "1999-12-31|180|lb", tomorrow + "|180|lb", day(22) + "|5|lb"].join(";");
      await p.goto(BASE + "/trending-weight-tracker/#hk=" + encodeURIComponent(hk)); await sleep(2800);
      const title = (await p.textContent("dialog.mb-sheet[open] h2", { timeout: 3000 }).catch(() => "")).trim();
      const body = (await p.textContent("dialog.mb-sheet[open]", { timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
      ok(title === "Add 2 weigh-ins from Apple Health?" && /3 lines couldn.t be read/.test(body) && !/#hk=/.test(p.url()), "#hk on: the preview asks 'Add 2 weigh-ins from Apple Health?' and counts the 3 refused lines ('" + title + "')");
      ok(!posts(m).length, "#hk on: nothing is sent before a tap");
      const tg = await p.$$eval("dialog.mb-sheet[open] [data-act=hk-save], dialog.mb-sheet[open] .mb-link[data-mb=close]", (bs) => bs.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
      ok(tg.length === 2 && tg.every(([w, h]) => w >= 48 && h >= 48), "#hk preview: Save and Cancel are 48px targets (" + tg.map((t) => t.join("x")).join(", ") + ")");
      await p.click("dialog.mb-sheet[open] .mb-link[data-mb=close]", { timeout: 3000 }).catch(() => {}); await sleep(900);
      ok(!posts(m).length && m.db.weight_log.length === n0 && !(await p.locator("dialog.mb-sheet[open]").count()), "#hk on: Cancel closes the preview and saves nothing");
      await p.evaluate((h) => { location.hash = "hk=" + h; }, encodeURIComponent(hk)); await sleep(1400);
      await p.click("dialog.mb-sheet[open] [data-act=hk-save]", { timeout: 3000 }).catch(() => {}); await sleep(1500);
      const sent = posts(m).map((x) => JSON.parse(x.body || "[]")).flat();
      ok(sent.length === 2 && sent.map((r) => r.logged_on + "|" + r.weight + "|" + r.unit).sort().join() === [day(4) + "|181.2|lb", day(13) + "|82.4|kg"].sort().join() && m.db.weight_log.length === n0 + 2,
        "#hk on: Save sends only the 2 valid rows (" + sent.map((r) => r.logged_on + " " + r.weight + " " + r.unit).join(", ") + ")");
      ok(!m.errors.length, "#hk on: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // h) Apple Health export.xml: Cancel while a slice is in flight (a test-only gate holds the second 4 MB slice).
    //    Nothing stale leaks back: no preview, no 'Reading' text, no POST, the controls work. Five times on one page.
    {
      const os = require("os"), fs = require("fs"), path = require("path");
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-health-")), big = path.join(dir, "export.xml"), small = path.join(dir, "small", "export.xml");
      fs.mkdirSync(path.dirname(small));
      const rec = (d, v) => ' <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" device="&lt;&lt;HKDevice: 0x1&gt;, name:Scale&gt;" unit="lb" creationDate="' + d + ' 08:00:00 -0800" startDate="' + d + ' 07:10:00 -0800" endDate="' + d + ' 07:10:00 -0800" value="' + v + '"/>\n';
      const filler = ' <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Phone" unit="count" creationDate="2026-01-01 08:00:00 -0800" startDate="2026-01-01 07:00:00 -0800" endDate="2026-01-01 07:30:00 -0800" value="812"/>\n';
      let x = '<?xml version="1.0" encoding="UTF-8"?>\n<HealthData locale="en_US">\n';
      for (let k = 400; k > 300; k--) x += rec(day(k), (190 - k / 100).toFixed(1));
      x += filler.repeat(Math.ceil(12.5 * 1024 * 1024 / filler.length)) + "</HealthData>\n";
      fs.writeFileSync(big, x);
      fs.writeFileSync(small, '<?xml version="1.0"?>\n<HealthData>\n' + rec(day(30), 181.2) + rec(day(31), 181.6) + rec(day(32), 182) + "</HealthData>\n");
      const m = await member(b, { seed: "established", constraints: dbRules }); const p = m.page;
      await m.ctx.addInitScript(() => {
        const orig = FileReader.prototype.readAsArrayBuffer;
        window.__bmArm = () => { window.__bmCalls = 0; window.__bmGate = new Promise((r) => { window.__bmRelease = r; }); };
        window.__bmArm();
        FileReader.prototype.readAsArrayBuffer = function (blob) {
          const self = this;
          if (window.__bmCalls++ === 0) return orig.call(self, blob);
          window.__bmGate.then(() => orig.call(self, blob));
        };
      });
      await openImport(p);
      const settle = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
      let good = 0;
      for (let i = 1; i <= 5; i++) {
        await p.evaluate(() => window.__bmArm());
        await p.setInputFiles("#wt-file", big);
        await p.waitForFunction(() => /Reading your Apple Health export/.test((document.querySelector(".wt-impmsg") || {}).textContent || "") && window.__bmCalls >= 2, null, { timeout: 8000 }).catch(() => {});
        const held = await p.evaluate(() => window.__bmCalls);
        if (i === 1) {
          const cbox = await p.locator("[data-act=read-cancel]").boundingBox().catch(() => null);
          ok(!!cbox && cbox.height >= 48 && cbox.width >= 48, "the export.xml Cancel is a 48px target (" + (cbox ? Math.round(cbox.width) + "x" + Math.round(cbox.height) : "missing") + ")");
        }
        const clicked = await p.click("[data-act=read-cancel]", { timeout: 3000 }).then(() => true, () => false);
        await p.evaluate(() => window.__bmRelease()); await settle();
        const st = await p.evaluate(() => ({ prev: !!document.querySelector(".wt-preview"), reading: /Reading/.test(document.getElementById("tracker").textContent), file: document.getElementById("wt-file") && !document.getElementById("wt-file").disabled, parse: !document.querySelector("[data-act=parse]").disabled }));
        const okI = held >= 2 && clicked && !st.prev && !st.reading && st.file && st.parse && !posts(m).length && !m.errors.length;
        if (okI) good++;
        else console.log("    iteration " + i + ": " + JSON.stringify({ held, clicked, st, posts: posts(m).length, errors: m.errors }));
      }
      ok(good === 5, "export.xml Cancel with a slice in flight: no preview, no 'Reading', no POST, controls enabled, no page error, 5 of 5 times (" + good + ")");
      // variant: Cancel, release the stale slice, then at once choose a small export: its preview lists exactly its 3 days
      await p.evaluate(() => window.__bmArm());
      await p.setInputFiles("#wt-file", big);
      await p.waitForFunction(() => window.__bmCalls >= 2, null, { timeout: 8000 }).catch(() => {});
      await p.click("[data-act=read-cancel]", { timeout: 3000 }).catch(() => {});
      await p.evaluate(() => window.__bmRelease());
      await p.setInputFiles("#wt-file", small);
      await p.waitForSelector(".wt-preview", { timeout: 6000 }).catch(() => {}); await settle();
      const days = await p.$$eval(".wt-preview .wt-table tr", (rs) => rs.map((r) => r.textContent));
      ok(days.length === 3 && !days.some((t) => /\+/.test(t)) && /Found 3 days/.test(await p.textContent(".wt-impmsg", { timeout: 3000 }).catch(() => "")), "a new file chosen right after Cancel: its preview lists exactly its 3 days (" + days.length + ")");
      ok(!posts(m).length && !m.errors.length, "export.xml: no POST before Import, no page errors " + m.errors.join("; "));
      fs.rmSync(dir, { recursive: true, force: true });
      await m.ctx.close();
    }
  }

  console.log("14. Moving weigh-ins from this device into the account (W7): cleaned, chunked, newest edit wins");
  {
    // a) 3,650 entries on this device; 1,100 of those dates are already in the account (the read cap is 1,000 rows),
    //    50 of them edited more recently there. Every read URL stays short and the newer edit wins for every date.
    const now = Date.now(), H = 3600e3, N = 3650;
    const local = []; for (let k = N; k >= 1; k--) local.push({ date: day(k), weight: 150 + (k % 40) / 10, unit: "lb", note: "", tags: [], edited: new Date(now - 24 * H).toISOString() });
    const overlap = local.slice(0, 1100).map((e) => e.date), newer = new Set(overlap.slice(1050, 1100));   // the last 50 the account holds: past a single 1,000-row read
    const seed = () => ({ profiles: [SEEDS.empty().profiles[0]], saved_results: [], weight_log: overlap.map((d, i) => ({ id: "s" + i, user_id: "U", logged_on: d, weight: newer.has(d) ? 199.9 : 111.1, unit: "lb", note: newer.has(d) ? "server" : null, tags: [],
      updated_at: new Date(now + (newer.has(d) ? H : -48 * H)).toISOString() })) });
    const m = await member(b, { seed, local, maxRows: 1000, constraints: dbRules }); const p = m.page;
    const statuses = []; p.on("response", (r) => { if (/supabase\.co\/rest\/v1\/weight_log/.test(r.url())) statuses.push(r.status()); });
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(3000);
    ok(new RegExp(N.toLocaleString("en-US").replace(",", ",?") + " weigh-ins saved on this device").test(await p.textContent(".mb-page")), "3,650 entries: the prompt counts them all");
    await p.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {});
    await p.waitForFunction(() => !document.querySelector(".mb-import"), null, { timeout: 60000 }).catch(() => {});
    await sleep(800);
    const gets = m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/weight_log");
    const longest = Math.max.apply(null, gets.map((x) => ("https://bmreview.supabase.co" + x.path + x.q).length).concat([0]));
    ok(gets.length && gets.every((x) => ("https://bmreview.supabase.co" + x.path + x.q).length < 8000), "every weight_log read URL is under 8,000 characters (" + gets.length + " reads, longest about " + longest + ")");
    const byDate = {}; m.db.weight_log.forEach((w) => { byDate[w.logged_on] = w; });
    const keptServer = [...newer].filter((d) => byDate[d] && +byDate[d].weight === 199.9 && byDate[d].note === "server").length;
    ok(keptServer === 50, "the 50 dates edited later in the account keep the account's values (" + keptServer + " of 50)");
    const tookLocal = overlap.filter((d) => !newer.has(d)).filter((d) => byDate[d] && +byDate[d].weight !== 111.1).length;
    ok(tookLocal === 1050, "the 1,050 dates edited later on this device take this device's values (" + tookLocal + " of 1,050)");
    ok(m.db.weight_log.length === N, "every date is in the account once (" + m.db.weight_log.length + " rows)");
    const postSizes = m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log").map((x) => JSON.parse(x.body || "[]").length);
    ok(postSizes.length >= 2 && postSizes.every((n) => n <= 500), "the upload is sent in parts of at most 500 rows (" + postSizes.join(", ") + ")");
    ok(!statuses.some((s) => s >= 400) && !m.errors.length, "no request refused, no page errors (" + statuses.filter((s) => s >= 400).join(",") + ") " + m.errors.join("; "));
    ok(!(await p.evaluate(() => localStorage.getItem("bm.weighins"))), "after every part succeeded, nothing is left on this device");
    await m.ctx.close();
  }
  {
    // b) rows the database would refuse are never sent, and the prompt counts exactly the rows that are
    const now = Date.now(), H = 3600e3;
    const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })();
    const local = [
      { date: day(5), weight: 182.4, unit: "lb", edited: new Date(now - 3 * H).toISOString() },
      { date: "2026-02-30", weight: 180, unit: "lb" }, { date: "2026-13-01", weight: 180, unit: "lb" },
      { date: day(6), weight: 0.0, unit: "lb" }, { date: day(7), weight: 43.9, unit: "lb" },
      { date: day(8), weight: 81.2, unit: "kg", edited: new Date(now - 5 * H).toISOString() },
      { date: day(5), weight: 182.9, unit: "lb", note: "newer", edited: new Date(now - 1 * H).toISOString() },   // the same date, edited later
      { date: tomorrow, weight: 181, unit: "lb" },
      { date: day(9), weight: 183, unit: "lb" },
    ];
    const m = await member(b, { seed: "empty", local, constraints: dbRules }); const p = m.page;
    const statuses = []; p.on("response", (r) => { if (/supabase\.co\/rest\/v1\/weight_log/.test(r.url())) statuses.push(r.status()); });
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    ok(/3 weigh-ins saved on this device/.test(await p.textContent(".mb-page")), "mixed data: the prompt says 3 weigh-ins");
    await p.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {}); await sleep(400);
    const toast = ((await p.textContent(".bm-toast", { timeout: 4000 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
    await sleep(1200);
    const sent = m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/weight_log").map((x) => JSON.parse(x.body || "[]")).flat();
    ok(sent.length === 3 && sent.map((r) => r.logged_on).sort().join() === [day(9), day(8), day(5)].sort().join(), "mixed data: the 3 rows the prompt counted are the 3 sent (" + sent.map((r) => r.logged_on).join(", ") + ")");
    const d5 = m.db.weight_log.find((w) => w.logged_on === day(5));
    ok(m.db.weight_log.length === 3 && d5 && +d5.weight === 182.9 && d5.note === "newer", "mixed data: 3 rows saved; for the repeated date the later edit is the one kept (" + (d5 && d5.weight) + ")");
    ok(!statuses.some((s) => s === 400) && statuses.length > 0, "mixed data: the database's rules refused nothing (statuses " + statuses.join(",") + ")");
    ok(/6\b/.test(toast) && /3 weigh-ins/.test(toast), "mixed data: the toast says 3 were added and mentions the 6 left out ('" + toast + "')");
    ok(!(await p.evaluate(() => localStorage.getItem("bm.weighins"))) && !m.errors.length, "mixed data: everything removed from this device after the upload, including the rows left out; no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // c) a note or tags the account would refuse (an older or hand-edited copy): the weigh-in still goes, trimmed to fit
    const long = "n".repeat(299) + "😀", many = Array.from({ length: 14 }, (_, i) => "tag" + i), wide = ["a".repeat(250), "b".repeat(200), "c"];
    const local = [
      { date: day(2), weight: 180.2, unit: "lb", note: long, tags: [] },
      { date: day(3), weight: 180.4, unit: "lb", note: "", tags: many },
      { date: day(4), weight: 180.6, unit: "lb", note: "ok", tags: "morning" },
      { date: day(5), weight: 180.8, unit: "lb", note: "a\u0000b\uD800", tags: [null, 7, "gym\u0000"] },
      { date: day(6), weight: 181.0, unit: "lb", note: 42, tags: wide },
    ];
    const m = await member(b, { seed: "empty", local, constraints: dbRules }); const p = m.page;
    const statuses = []; p.on("response", (r) => { if (/supabase\.co\/rest\/v1\/weight_log/.test(r.url())) statuses.push(r.status()); });
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    ok(/5 weigh-ins saved on this device/.test(await p.textContent(".mb-page")), "notes and tags: the prompt says 5 weigh-ins");
    await p.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {}); await sleep(1800);
    ok(!statuses.some((s) => s === 400) && statuses.length > 0, "notes and tags: the database's rules refused nothing (statuses " + statuses.join(",") + ")");
    const by = {}; m.db.weight_log.forEach((w) => { by[w.logged_on] = w; });
    ok(m.db.weight_log.length === 5, "notes and tags: all 5 weigh-ins are in the account (" + m.db.weight_log.length + ")");
    ok(by[day(2)] && [...by[day(2)].note].length === 280 && !/\uD83D$/.test(by[day(2)].note), "notes and tags: a 300-character note is kept to its first 280 characters, no half emoji");
    ok(by[day(3)] && by[day(3)].tags.length === 12 && by[day(4)] && Array.isArray(by[day(4)].tags) && !by[day(4)].tags.length && by[day(4)].note === "ok", "notes and tags: 14 tags become the first 12; tags that aren't a list are dropped, the note stays");
    ok(by[day(5)] && by[day(5)].note === "ab" && JSON.stringify(by[day(5)].tags) === '["gym"]' && by[day(6)] && by[day(6)].note == null && JSON.stringify(by[day(6)].tags) === JSON.stringify(wide.slice(0, 1).concat(["c"])), "notes and tags: unusable characters and non-text values are dropped, and tags stop at 400 characters joined (" + JSON.stringify(by[day(6)] && by[day(6)].tags.map((t) => t.length)) + ")");
    ok(!(await p.evaluate(() => localStorage.getItem("bm.weighins"))) && !m.errors.length, "notes and tags: nothing left on this device, no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // d) nothing new to add (the account's copy is newer) and one row left out: the toast doesn't say "0 weigh-ins … now in your profile"
    const now = Date.now(), H = 3600e3;
    const local = [{ date: day(2), weight: 170, unit: "lb", edited: new Date(now - 48 * H).toISOString() }, { date: "2026-02-30", weight: 170, unit: "lb" }];
    const seed = () => ({ profiles: [SEEDS.empty().profiles[0]], saved_results: [], weight_log: [{ id: "s1", user_id: "U", logged_on: day(2), weight: 171, unit: "lb", note: null, tags: [], updated_at: new Date(now - H).toISOString() }] });
    const m = await member(b, { seed, local, constraints: dbRules }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click("[data-act=local-add]", { timeout: 3000 }).catch(() => {}); await sleep(400);
    const toast = ((await p.textContent(".bm-toast", { timeout: 4000 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
    ok(toast && !/\b0 weigh-ins/.test(toast) && /\b1 weigh-in from this device couldn.t be added/.test(toast), "nothing new to add: the toast only mentions the row left out ('" + toast + "')");
    ok(+m.db.weight_log[0].weight === 171 && m.db.weight_log.length === 1, "nothing new to add: the account's newer value stays");
    await m.ctx.close();
  }

  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
