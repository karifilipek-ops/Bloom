// Members beta (private preview): access states, saving and recovery, account boundaries, privacy, motion and layout.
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
const HABIT_TEASER = 'main.home .tile[data-preview-tile="habit-tracker"]';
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
    // a) the live site: accounts switch off. No member shell, no save controls, profile not available.
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route("https://www.bodymath.io/**", async (route) => { const u = new URL(route.request().url()); if (u.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" }); route.fulfill({ response: await route.fetch({ url: BASE + u.pathname + u.search }) }); });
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
    ok(await m.page.locator(".mb-mytools").count() === 1 && !(await m.page.locator(".mb-mytools a[href='/habits/']").count()), "beta: directory shows My tools (Weight), no Habits");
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
    ok(prof4 === "mb-hero,mb-card,mb-sechead,mb-list,mb-sechead,mb-list" && !(await m.page.locator(".mb-habrow").count()), "allowlisted: Profile has the same layout as with three tabs (" + prof4 + ")");
    await m.page.click(".mb-tab:has-text('Habits')"); await sleep(2600);
    const hday = await m.page.getAttribute(".mb-hbday", "aria-label").catch(() => "");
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
    await m.page.click('.tabs .tab[data-f="training"]'); await sleep(300);
    const inTraining = await teaser.isVisible();
    await m.page.click('.tabs .tab[data-f="all"]'); await sleep(300);
    ok(!inTraining && !(await teaser.isVisible()) && await m.page.locator("main.home .sri-tile").isVisible(), "allowlisted, home: the teaser stays hidden under the Training and All filters (the Supplement Research Index teaser still shows)");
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
    // a) from the first frame of every member screen: the tab bar, no public menu or footer, no Habits app header;
    //    a screen seen before in this tab shows its last view at once (no empty frame)
    const m = await member(b, { seed: "established", tester: true }); const p = m.page;
    await m.ctx.addInitScript(() => {
      const log = []; let n = 0; const vis = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0; };
      const st = () => { const r = document.querySelector("#profile, #tracker, #habits, main.home"); log.push({ tabs: document.querySelectorAll(".mb-tab").length, pub: vis(".site-header .nav") || vis(".site-footer") || vis(".hb-top"), h: r ? r.getBoundingClientRect().height : 0, held: !!document.querySelector(".mb-held") }); if (++n < 40) requestAnimationFrame(st); else sessionStorage.setItem("__fl" + location.pathname, JSON.stringify(log)); };
      requestAnimationFrame(st);
    });
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    for (const s of ["/trending-weight-tracker/", "/habits/", "/", "/profile/", "/trending-weight-tracker/"]) { await p.click(`.mb-tab[href='${s}']`); await sleep(1700); }
    const logs = await p.evaluate(() => ["/trending-weight-tracker/", "/habits/", "/", "/profile/"].map((u) => JSON.parse(sessionStorage.getItem("__fl" + u) || "[]")));
    ok(logs.every((l) => l.length && l.every((x) => x.tabs >= 3)), "every frame of every member screen has the tab bar");
    ok(logs.every((l) => l.every((x) => !x.pub)), "no frame shows the public Calculators menu, the footer or the Habits app header");
    ok(logs[3][0] && logs[3][0].held && logs[3][0].h > 300, "coming back to Profile: its last view is there in the first frame (" + Math.round(logs[3][0].h) + " px)");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // b) the chart: one frame, the same days moving point by point, ending exactly on the real card; timing 0-400 / 450-950
    const m = await member(b, { seed: "established", tester: true }); const p = m.page;
    await m.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    const real = () => { const c = document.querySelector("#mb-wcard, #mb-wchart"), path = c.querySelector("path[data-pts]"), M = path.getScreenCTM(), raw = JSON.parse(path.getAttribute("data-pts")), r = c.getBoundingClientRect(); const P = (q) => [M.a * q[1] + M.c * q[2] + M.e, M.b * q[1] + M.d * q[2] + M.f]; return { box: [r.x, r.y, r.width, r.height], a: P(raw[0]), z: P(raw[raw.length - 1]) }; };
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    for (const [name, s] of [["into Weight", "/trending-weight-tracker/"], ["back to Profile", "/profile/"]]) {
      await p.click(`.mb-tab[href='${s}']`); await sleep(1700);
      const log = await p.evaluate(() => window.__BM_GROW_LOG), r = await p.evaluate(real), L = log[log.length - 1];
      const dl = Math.max(Math.abs(L.pts[0][1] - r.a[0]), Math.abs(L.pts[0][2] - r.a[1]), Math.abs(L.pts[1][1] - r.z[0]), Math.abs(L.pts[1][2] - r.z[1]));
      const db = Math.max(Math.abs(L.box.x - r.box[0]), Math.abs(L.box.y - r.box[1]), Math.abs(L.box.w - r.box[2]), Math.abs(L.box.h - r.box[3]));
      ok(L.match && dl < 0.5 && db < 0.5, name + ": the same 30 days, line ends on the real chart (" + dl.toFixed(2) + " px), frame on the real card (" + db.toFixed(2) + " px)");
      const at = (ms) => log.find((x) => x.ms >= ms) || {};
      ok(L.ms >= 950 && at(400).old < 0.01 && at(450).nu < 0.01 && at(950).nu === 1 && log[0].old === 1, name + ": card details out over 0-400 ms, in over 450-950 ms; the rest of the screen once the card has passed (ends at " + L.ms + " ms)");
      ok(await p.locator(".mb-grow, .mb-grow-line").count() === 0, name + ": the overlay is gone, one card left");
    }
    // another range on Weight: the lines don't cover the same days, so nothing pretends to match
    await p.click(".mb-tab[href='/trending-weight-tracker/']"); await sleep(1700);
    await p.locator(".wt-ranges button", { hasText: "90" }).click(); await sleep(600);
    await p.evaluate(() => { sessionStorage.setItem("__x", "1"); });
    await m.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    await p.click(".mb-tab[href='/profile/']"); await sleep(1700);
    const lq = await p.evaluate(() => window.__BM_GROW_LOG);
    ok(lq.length > 1 && lq.slice(1).every((x) => !x.match) && await p.locator(".mb-grow").count() === 0, "90 days on Weight: a quiet cross-fade, no line drawn between different days");
    await m.ctx.close();
    // very little history (3 days): still the same days on both
    const m2 = await member(b, { seed: () => { const s = SEEDS.empty(); s.weight_log = SEEDS.established().weight_log.slice(-3); return s; } }); const p2 = m2.page;
    await m2.ctx.addInitScript(() => { window.__BM_GROW_LOG = []; });
    await p2.goto(m2.BASE + "/profile/"); await sleep(2400); await p2.click(".mb-tab[href='/trending-weight-tracker/']", { force: true }); await sleep(1700);
    const l2 = await p2.evaluate(() => window.__BM_GROW_LOG);
    ok(l2.length && l2[l2.length - 1].match, "three days of history: the line still moves point by point");
    await m2.ctx.close();
  }
  {
    // c) spacing at 390 x 844: the weight panel clears the tabs on arrival, the page ends 24-32 px above them; the Weight card leaves room for the milestone and Logbook
    const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    const pf = await p.evaluate(() => { const rows = [...document.querySelectorAll(".pf-statlist .mb-row")]; return { rows: rows.length, wcard: document.querySelector("#mb-wcard").getBoundingClientRect().bottom + 5, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top, card: document.querySelector("#mb-wcard").getBoundingClientRect().height, bg: getComputedStyle(document.querySelector(".mb-tabs")).backgroundColor }; });
    // the room keeps its original size (358 px box, 331 px of walls on a 390 px phone); Profile scrolls instead
    const rm = await p.evaluate(() => Math.round(document.querySelector(".pf-room-cv").getBoundingClientRect().width));
    ok(rm === 358, "Profile: the room is at its original size on a 390 px phone (" + rm + " px box)");
    await p.evaluate(() => scrollTo(0, 1e6)); await sleep(300);
    ok(pf.rows === 5 && pf.wcard <= pf.tabs, "Profile: on arrival the chart and Log today's weight end above the tabs (" + Math.round(pf.wcard) + " ≤ " + Math.round(pf.tabs) + "); five stat rows");
    const sc = await p.evaluate(() => ({ end: document.querySelector("#profile .mb-page > :last-child").getBoundingClientRect().bottom + 4, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top }));
    ok(sc.tabs - sc.end >= 24 && sc.tabs - sc.end <= 32, "Profile: scrolled to the end, the last section ends " + Math.round(sc.tabs - sc.end) + " px above the tabs (24-32)");
    await p.evaluate(() => scrollTo(0, 0)); await sleep(200);
    ok(pf.card <= 222, "Profile: the weight card is " + Math.round(pf.card) + " px (was 234)");
    ok(pf.bg === "rgb(255, 255, 255)", "the tab bar is opaque");
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    const wt = await p.evaluate(() => ({ card: document.querySelector("#mb-wchart").getBoundingClientRect().height, book: document.querySelector(".mb-booklink").getBoundingClientRect().bottom, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top, fine: document.querySelectorAll("#mb-wchart .wc-fine, #mb-wchart .wc-band").length, tail: document.querySelectorAll("#mb-wchart .wc-tail").length,
      fill: (() => { const u = document.querySelector("#mb-wchart .wc-under"), t = document.querySelector("#mb-wchart path[data-pts]"); return u && t ? u.getBBox().y + u.getBBox().height <= +t.getAttribute("data-base") + 0.5 : false; })(), unit: document.querySelector("#mb-wchart .wt-st:last-child b").textContent }));
    ok(wt.card <= 360 && wt.book <= wt.tabs, "Weight: chart card " + Math.round(wt.card) + " px (was 446); Logbook ends above the tabs");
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
    const muscle = async (p) => { await p.fill("#height-ft", "5"); await p.fill("#height-in", "10"); await p.fill("#weight", "180"); await p.fill("#wrist", "7"); await p.fill("#ankle", "9"); await p.click("#form button[type=submit]"); };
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
    ok(/Habits isn.t available right now\./.test(await p.textContent("#habits")) && !(await p.$(".mb-hbday")), "/habits/ on its next load: 'Habits isn’t available right now.'");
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
    // g) Habits for an existing tester: today first, instant check-off that moves into Done once, Undo, progress grid first
    const m = await member(b, { seed: habitsSeed, tester: true, slow: 400 }); const p = m.page;
    await p.goto(m.BASE + "/habits/"); await sleep(3200);
    const head = await p.evaluate(() => ({ panel: document.querySelector(".mb-hbday").getBoundingClientRect().height, order: [...document.querySelectorAll(".mb-hbsec h2")].map((x) => x.textContent).join(","), chip: !!document.querySelector(".mb-header .mb-testchip"), brand: !!document.querySelector(".mb-header .brand-mark") }));
    ok(head.panel <= 110, "Today: the day panel is " + Math.round(head.panel) + " px (was 414)");
    ok(/^Up next,This week,Done today/.test(head.order), "Today: " + head.order);
    ok(head.chip && head.brand, "Habits: the shared header with the wordmark and the TEST marker");
    const before = m.log.filter((x) => /habit_set_done/.test(x.path)).length;
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(60);
    const instant = await p.evaluate(() => { const r = [...document.querySelectorAll(".hb-row")].find((x) => /Take creatine/.test(x.textContent)); return { pressed: r.querySelector(".hb-check").getAttribute("aria-pressed"), inDone: /Done/.test(r.closest(".hb-list").previousElementSibling.textContent), moving: r.getAnimations().length > 0 }; });
    ok(instant.pressed === "true" && instant.inDone && instant.moving, "check-off shows at once (before the save answers) and the row moves into Done " + JSON.stringify(instant));
    await sleep(1200);
    ok(m.log.filter((x) => /habit_set_done/.test(x.path)).length - before === 1, "one tap, one save");
    const counts = async () => p.evaluate(() => ({ c: document.querySelector(".mb-hbcount").textContent, xp: ([...document.querySelectorAll(".mb-hbsec")].find((x) => /Done today/.test(x.textContent)) || { textContent: "" }).textContent.replace(/\s+/g, " ").replace(/Done today/i, "").trim() }));
    const c1 = await counts();
    ok(c1.c === "2 of 5 done" && /70 \/ 105/.test(c1.xp), "after the check: 2 of 5 done, 70 / 105 daily XP (" + c1.c + ", " + c1.xp + ")");
    ok(await p.locator(".mb-hbundo").count() === 1, "a quick Undo shows above the tabs");
    ok(/\+35 XP/.test(await p.textContent(".mb-hbundo")) && !(await p.locator(".hb-toast:not([hidden])").count()), "one confirmation: the bar shows the +35 XP that tap earned, no separate XP notice");
    await p.click(".mb-hbundo button"); await sleep(1200);
    const c2 = await counts();
    ok(await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").getAttribute("aria-pressed") === "false" && c2.c === "1 of 5 done" && /35 \/ 105/.test(c2.xp), "Undo takes it back: " + c2.c + ", " + c2.xp);
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(1200);
    await p.reload(); await sleep(3200);
    const c3 = await counts();
    ok(c3.c === "2 of 5 done" && /70 \/ 105/.test(c3.xp), "recheck and reload: " + c3.c + ", " + c3.xp);
    ok(!(await p.locator(".mb-hbrem, #hb-main [data-nav=reminders]").count()), "no push reminders in the members beta");
    // a long name: check off, Undo from the bar, check again; the bar keeps Undo whole and the reward goes with Undo
    const long = p.locator(".hb-row", { hasText: "Drink a full glass" });
    await long.locator(".hb-check").click(); await sleep(1300);
    const bar = await p.evaluate(() => { const b = document.querySelector(".mb-hbundo"), n = b.querySelector(".mb-hbundo-n"), u = b.querySelector("button"), r = b.getBoundingClientRect(), ur = u.getBoundingClientRect();
      return { l: Math.round(r.left), r: Math.round(innerWidth - r.right), cut: n.scrollWidth > n.clientWidth, undoIn: ur.right <= r.right && ur.width >= 50, xp: b.textContent, tabs: document.querySelector(".mb-tabs").getBoundingClientRect().top - r.bottom }; });
    ok(bar.l === 16 && bar.r === 16 && bar.cut && bar.undoIn && /\+35 XP/.test(bar.xp) && bar.tabs > 0, "long name: 16 px sides, the name is shortened, Undo stays whole, actual XP shown, above the tabs " + JSON.stringify(bar));
    const xpBefore = (await counts()).xp;
    await p.click(".mb-hbundo button"); await sleep(1300);
    const after = await counts();
    ok(!(await p.locator(".mb-hbundo").count()) && !(await p.locator(".hb-toast:not([hidden])").count()) && /70 \/ 105/.test(after.xp) && /105 \/ 105|105/.test(xpBefore), "Undo: the bar and its reward go, daily XP back to " + after.xp);
    await long.locator(".hb-check").click(); await sleep(1300);
    ok(/\+35 XP/.test(await p.textContent(".mb-hbundo")) && /105 \/ 105/.test((await counts()).xp), "checked again: +35 XP once more (" + (await counts()).xp + ")");
    await p.locator(".hb-row", { hasText: "Take creatine" }).locator(".hb-check").click(); await sleep(1200);
    await p.click(".mb-hbseg a[data-nav=progress]"); await sleep(1200);
    const pr = await p.evaluate(() => [...document.querySelectorAll("#hb-main > *")].map((x) => x.className.split(" ").find((c) => /^mb-p/.test(c)) || "").filter(Boolean).slice(0, 4).join(","));
    ok(/^mb-pchead,mb-pcard,mb-plv,mb-pcounts/.test(pr), "Progress: the 28-day grid first, then the character and XP, then the counts");
    for (let i = 0; i < 6 && !/Stretch/.test(await p.textContent(".mb-pcpick")); i++) { await p.click(".mb-pcpick"); await sleep(400); }
    const g = await p.$$eval(".mb-pcgrid .mb-pc", (e) => e.map((x) => x.className.replace("mb-pc ", "")));
    // the grid runs Monday to Sunday over four weeks, ending on this week's Sunday: today sits at 21 + its weekday, and
    // the days after it this week are ahead (none on a Sunday). Stretch started 3 days ago (day(3) in habitsSeed), so it
    // is computed from today's real weekday here; tests h) below pin the clock to a Wednesday, a Sunday and a Monday.
    const firstOn = g.findIndex((x) => x !== "inactive"), dow = HL.isoDow(today()), iT = 21 + dow - 1;
    ok(/Stretch/.test(await p.textContent(".mb-pcpick")) && g.length === 28 && firstOn === iT - 3 && g.slice(0, firstOn).every((x) => x === "inactive") && !g.slice(0, iT + 1).includes("future") &&
      g.slice(iT + 1).length === 7 - dow && g.slice(iT + 1).every((x) => x === "future"), "a habit started 3 days ago (today a " + HL.longDate(today()).split(",")[0] + "): days before it started are blank (not missed), the " + (7 - dow) + " days ahead this week marked ahead (" + g.join(",") + ")");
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
      const start = HL.addDays(T, off), st = HL.addDays(T, -30), ws = HL.weekStart(T), dow = HL.isoDow(T), iT = 21 + dow - 1, iS = iT + off;
      const seed = () => { const s = SEEDS.notToday(), H = (id, name, tpl, icon, cad, from, so) => ({ id, user_id: "U", name, template: tpl, icon, color: "lavender", kind: "binary", unit: null, quick_add: null, cadence: cad, start_date: from, archived_at: null, archived_on: null, reminder_enabled: false, sort_order: so, version: 1 });
        s.habits = [H("h1", "Stretch", "stretch", "star", "daily", start, 1), H("h2", "Train", "train", "dumbbell", "weekly", st, 2)];
        s.habit_revisions = [{ habit_id: "h1", user_id: "U", effective_from: start, target: 1, days: 127 }, { habit_id: "h2", user_id: "U", effective_from: st, target: 3, days: 127 }];
        s.habit_entries = []; s.habit_week_pauses = []; return s; };
      const m = await member(b, { seed, tester: true }); const p = m.page;
      await m.clock(Date.parse(T + "T15:00:00Z"));
      await p.goto(m.BASE + "/habits/"); await p.waitForSelector(".mb-hbday", { timeout: 15000 }); await sleep(1500);
      const wk = await p.evaluate(() => { const h = [...document.querySelectorAll(".mb-hbsec")].find((x) => /This week/.test(x.textContent)); return h ? h.querySelector("span").textContent : ""; });
      const wkWant = HL.shortDate(ws) + " – " + (+HL.addDays(ws, 6).slice(8));
      ok(/Sunday|Monday|Wednesday/.test(HL.longDate(T)) && (await p.textContent(".mb-hbdate .mb-dlong")) === HL.longDate(T) && wk === wkWant, "pinned to " + label + ": Today shows " + HL.longDate(T) + " and This week is " + wkWant + " (" + wk + ")");
      await p.click(".mb-hbseg a[data-nav=progress]"); await p.waitForSelector(".mb-pcgrid", { timeout: 5000 }); await sleep(800);
      for (let i = 0; i < 3 && !/Stretch/.test(await p.textContent(".mb-pcpick")); i++) { await p.click(".mb-pcpick"); await sleep(400); }
      const g = await p.$$eval(".mb-pcgrid .mb-pc", (e) => e.map((x) => x.className.replace("mb-pc ", "")));
      const sr = await p.$$eval(".mb-pcgrid .mb-pc .hb-sr", (e) => e.map((x) => x.textContent));
      const range = (await p.textContent(".mb-pchead .mb-small")).trim(), rangeWant = HL.shortDate(HL.addDays(ws, -21)) + " – " + HL.shortDate(HL.addDays(ws, 6));
      ok(/Stretch/.test(await p.textContent(".mb-pcpick")) && g.length === 28 && range === rangeWant && sr[iT].startsWith(HL.longDate(T) + ":") && g[iT] === "pending",
        "pinned to " + label + ": the grid runs " + rangeWant + " with today (" + HL.longDate(T) + ") in its own week's row, not done yet (" + range + ", cell " + iT + ": " + g[iT] + ")");
      ok(g.slice(0, iS).every((x) => x === "inactive") && g.slice(iS, iT).every((x) => x === "missed") && g.slice(iT + 1).length === 7 - dow && g.slice(iT + 1).every((x) => x === "future"),
        "pinned to " + label + ": days before " + HL.longDate(start) + " are blank (not missed), the days since are missed, and the " + (7 - dow) + " days ahead this week are ahead (" + g.join(",") + ")");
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
    await p.click("[data-act=help]"); await sleep(700);
    const help = await p.textContent("dialog.mb-sheet[open]");
    ok(!/no change/.test(help) && /Your last weigh-in was 60 days ago\./.test(help), "help sheet: real days only, and 'Your last weigh-in was 60 days ago.'");
    await p.click("dialog.mb-sheet[open] [data-mb=close]"); await sleep(500);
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
    ok((await logErr()) === "Enter a weight.", "local log form, empty: 'Enter a weight.'");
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

  console.log("15. Account deletion (one flow for Settings and the invite card), signing out, and Download my data");
  {
    // the contact address in the copy: the one members.js falls back to when the legal module isn't on the page
    const MAIL = (require("fs").readFileSync(require("path").join(__dirname, "../assets/js/members.js"), "utf8").match(/CONTACT_EMAIL\) \|\| "([^"]+)"/) || [])[1];
    const COPY = {
      nothing: "Couldn't delete your account just now. Nothing was removed. Try again, or email " + MAIL + ".",
      somePhotos: "Some of your photos were removed, but your account wasn't deleted. Try again, or email " + MAIL + ".",
      photosOnly: "Your photos were removed, but your account wasn't deleted. Try again to finish, or email " + MAIL + ".",
      signIn: "Your data was deleted, but we couldn't finish closing your sign-in. Try again to finish, or email " + MAIL + ".",
      offline: "You're offline. Check your connection and try again.",
      unsure: "We couldn't confirm what was removed. Your account wasn't deleted. Try again, or email " + MAIL + ".",
      unknown: "We couldn't confirm what was removed. Try again, or email " + MAIL + ".",
    };
    ok(/^[^@\s]+@[^@\s]+\.[a-z]+$/.test(MAIL || ""), "the deletion copy has a contact address");
    const tokenKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)));
    const reports = (p) => p.evaluate(() => window.__rep || []);
    // what the page itself sends to Supabase (the endpoint's own calls never pass through the browser)
    const pageCalls = (p) => { const out = []; p.on("request", (r) => { const u = new URL(r.url()); if (/supabase\.co$/.test(u.hostname)) out.push(r.method() + " " + u.pathname); }); return out; };
    const report = (ctx) => ctx.addInitScript(() => { window.__rep = []; window.BMReport = (n, d) => window.__rep.push([n, d]); });
    async function openSheet(p, from) {
      if (from === "settings") { await p.goto(BASE + "/profile/?view=settings"); await sleep(2400); await p.click("[data-act=delete]"); }
      else { await p.click("[data-act=acct-delete]"); }
      await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }); await sleep(500);
    }
    async function confirm(p) {
      const yes = p.locator("dialog.mb-sheet[open] [data-act=acct-yes]");
      const before = await yes.isDisabled();
      await p.fill("dialog.mb-sheet[open] #pf-confirm", "delete");
      return { before, after: await yes.isDisabled() };
    }
    // one tap: waits until the flow has finished (the button is back, or the sheet is gone), the automatic second try included
    async function tryOnce(p) {
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await sleep(300);
      await p.waitForFunction(() => { const y = document.querySelector("dialog.mb-sheet[open] [data-act=acct-yes]"); return !y || !y.disabled; }, null, { timeout: 8000 }).catch(() => {}); await sleep(300);
      return { text: ((await p.textContent("dialog.mb-sheet[open] .mb-err").catch(() => "")) || "").trim(), shown: await p.locator("dialog.mb-sheet[open] .mb-err").isVisible().catch(() => false),
        enabled: await p.locator("dialog.mb-sheet[open] [data-act=acct-yes]").isEnabled().catch(() => false), label: ((await p.textContent("dialog.mb-sheet[open] [data-act=acct-yes]").catch(() => "")) || "").trim() };
    }

    // a) Settings, an existing tester on the test site: the sheet says exactly what goes, from the one builder
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page;
      await openSheet(p, "settings");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      const built = await p.evaluate(() => BMMembers.deleteWarning(BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent; }));
      ok(body === built + " Download your data first.", "Settings: the delete sheet is deleteWarning(A) + 'Download your data first.' (" + body + ")");
      ok(body === "This permanently deletes your account and everything in it: saved results, weigh-ins with their notes and tags, your goals, body measurements, progress photos, habits, check-ins and XP, your consent records and your name and character. It can\u2019t be undone. Download your data first.",
        "Settings: test site + Habits tester: the list names photos, measurements, habits, check-ins and XP, and the consent records (X6), in order");
      ok(await p.getAttribute("dialog.mb-sheet[open] .pf-zap a.mb-link", "href") === "/profile/?view=privacy", "Settings: 'Download your data first' goes to Privacy & support");
      const c = await confirm(p);
      ok(c.before && !c.after, "the Delete button wakes only once DELETE is typed (case-insensitive)");
      ok(!m.errors.length, "Settings sheet: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      const m = await member(b, { seed: "established", noHabits: true, reduced: true }); const p = m.page;
      await openSheet(p, "settings");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      ok(!/habits/i.test(body) && /progress photos/.test(body), "Settings, no Habits for this account: the list leaves Habits out (" + body.slice(64, 170) + ")");
      await m.ctx.close();
    }
    {
      // (P7) a removed Habits tester still has habit rows (habit_remove_tester deletes only the habit_testers row; RLS
      // hides them, delete_my_account removes them): when habit_me says has_data, the list names Habits; an account that
      // never had any doesn't; a server without has_data keeps the old answer (Habits only when allowed)
      const warn = async (o, rows) => {
        const m = await member(b, Object.assign({ seed: "established", tester: false, reduced: true }, o)); const p = m.page;
        if (rows) { m.db.habits.push({ id: "hrm1", user_id: m.sb.uid, name: "Walk", kind: "binary", cadence: "daily", archived_at: null });
          m.db.habit_entries.push({ habit_id: "hrm1", user_id: m.sb.uid, local_date: "2026-12-01", value: 1, skipped: false, version: 1 }); }
        await openSheet(p, "settings");
        const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
        const errs = m.errors.slice(); await m.ctx.close(); return { body, errs };
      };
      let w = await warn({ habitMeHasData: true }, true);
      ok(/habits, check-ins and XP/.test(w.body) && !w.errs.length, "Settings, a removed Habits tester with habit data: the list names habits, check-ins and XP (" + w.body.slice(64, 200) + ")");
      w = await warn({ habitMeHasData: true }, false);
      ok(!/habits/i.test(w.body) && !w.errs.length, "Settings, an account that never had Habits: the list leaves Habits out (" + w.body.slice(64, 200) + ")");
      w = await warn({}, true);
      ok(!/habits/i.test(w.body) && !w.errs.length, "Settings, removed tester, server without habit_me.has_data: Habits only when allowed, as before (" + w.body.slice(64, 200) + ")");
    }
    {
      // habit_me never answers: after 2 s the warning is ready anyway, and lists Habits (never leaves anything out)
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.route("**/rest/v1/rpc/habit_me", () => {});   // the request never gets an answer
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(1500);
      const t0 = Date.now(); const html = await p.evaluate(() => BMMembers.deleteWarning(BMAuth)); const took = Date.now() - t0;
      ok(/habits, check-ins and XP/.test(html) && took >= 1500 && took < 3500, "deleteWarning: no Habits answer within 2 s lists Habits anyway (" + took + " ms)");
      await m.ctx.close();
    }
    {
      // (C31) habit_me answers with an error, or the request fails outright: the answer is unknown, so the warning lists
      // Habits (as on a timeout) for an account that isn't a tester; a server without habit_me (404) still leaves it out
      const failedMe = async (how) => {
        const m = await member(b, { seed: "established", tester: false, reduced: true }); const p = m.page;
        if (how === "error") m.setRpcFail("habit_me", 99, 503);
        if (how === "abort") await p.route("**/rest/v1/rpc/habit_me", (r) => r.abort("connectionreset"));
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(1500);
        const html = await p.evaluate(() => BMMembers.deleteWarning(BMAuth));
        const errs = m.errors.slice(); await m.ctx.close(); return { html, errs };
      };
      let w = await failedMe("error");
      ok(/habits, check-ins and XP/.test(w.html) && !w.errs.length, "deleteWarning: habit_me answers 503: the list names habits, check-ins and XP (" + w.html.slice(64, 220) + ")");
      w = await failedMe("abort");
      ok(/habits, check-ins and XP/.test(w.html) && !w.errs.length, "deleteWarning: the habit_me request fails (no answer): the list names habits, check-ins and XP (" + w.html.slice(64, 220) + ")");
      w = await failedMe("none");
      ok(!/habits/i.test(w.html) && !w.errs.length, "deleteWarning: habit_me answers no access: Habits left out, as before (" + w.html.slice(64, 220) + ")");
    }

    // b) every failure says what is true, re-enables the button and reports the stage; trying again finishes the job
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = pageCalls(p);
      await report(m.ctx);
      // a Habits tester with check-ins and XP (habit_xp_rewards included), so "every row is gone" covers those tables
      (m.db.habits = m.db.habits || []).push({ id: "hdel1", user_id: m.sb.uid, name: "Walk", kind: "binary", cadence: "daily", archived_at: null });
      (m.db.habit_entries = m.db.habit_entries || []).push({ habit_id: "hdel1", user_id: m.sb.uid, local_date: "2026-12-01", value: 1, skipped: false, version: 1 });
      (m.db.habit_xp_rewards = m.db.habit_xp_rewards || []).push({ user_id: m.sb.uid, kind: "weight", period: "2026-12-01", local_date: "2026-12-01", base: 10, xp: 10, policy: 1 });
      (m.db.habit_xp_awards = m.db.habit_xp_awards || []).push({ user_id: m.sb.uid, habit_id: "hdel1", local_date: "2026-12-01", xp: 35, policy: 1 });
      ok(["habits", "habit_entries", "habit_xp_rewards", "habit_xp_awards"].every((t) => (m.db[t] || []).some((r) => r.user_id === m.sb.uid)), "deletion fixture: the account has habits, check-ins and XP rows");
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); localStorage.setItem("bm.habitsView", "today"); sessionStorage.setItem("bm.habitsOk." + u, "1");
        localStorage.setItem("bm.saveQueue", JSON.stringify([{ owner: u, calculator: "tdee" }, { owner: "someone-else", calculator: "bmi" }])); localStorage.setItem("bm.unblockAt." + u, "1"); } }, m.sb.uid);
      await openSheet(p, "settings"); await confirm(p);
      // every answer here is a 5xx or no answer while online, so the page tries once more by itself: each tap sends two
      // requests, and the second answer is the one the copy describes (files removed by both tries are added up)
      const steps = [
        [[{ status: 502, body: { error: "wipe_failed", removed: 0 } }, { status: 502, body: { error: "wipe_failed", removed: 0 } }], COPY.nothing, "wipe_failed twice, nothing removed"],
        [[{ status: 502, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } }], COPY.nothing, "delete_failed twice, nothing removed"],
        // (P7) online with no answer twice: the request may have arrived, so whether the account went is unknown
        [[{ abort: true }, { abort: true }], COPY.unknown, "no answer twice (connection lost)"],
        [[{ status: 502, body: { error: "wipe_failed", removed: 1 } }, { status: 502, body: { error: "wipe_failed", removed: 2 } }], COPY.somePhotos, "wipe_failed after removing 1, then 2 files"],
        [[{ status: 502, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } }], COPY.photosOnly, "delete_failed, with 3 files removed by the taps before"],
        [[{ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 502, body: { error: "auth_delete_failed", removed: 0 } }], COPY.signIn, "auth_delete_failed"],
      ];
      for (const [answers, want, what] of steps) {
        const sent0 = m.api.log.length;
        m.api.plan.push(...answers);
        const r = await tryOnce(p);
        ok(r.shown && r.text === want && r.enabled && r.label === "Delete my account" && m.api.log.length - sent0 === 2 && !m.api.plan.length, what + ": '" + r.text + "', the button is back (" + (m.api.log.length - sent0) + " requests)");
      }
      const rep = await reports(p);
      ok(JSON.stringify(rep.map((x) => x[0] + ":" + x[1].stage + ":" + x[1].status)) === JSON.stringify(["account_delete_retry:retry:502", "account_delete:wipe_failed:502", "account_delete_retry:retry:502", "account_delete:delete_failed:502", "account_delete_retry:retry:0", "account_delete:network:0",
        "account_delete_retry:retry:502", "account_delete:wipe_failed:502", "account_delete_retry:retry:502", "account_delete:delete_failed:502", "account_delete_retry:retry:502", "account_delete:auth_delete_failed:502"]),
        "every failure calls BMReport('account_delete', {stage, status}), each automatic retry BMReport('account_delete_retry') " + JSON.stringify(rep.map((x) => x[1])));
      ok(rep.every((x) => JSON.stringify(Object.keys(x[1]).sort()) === '["stage","status"]' && typeof x[1].stage === "string" && typeof x[1].status === "number") && !JSON.stringify(rep).includes(m.sb.uid) && !/@|Bearer|ey[A-Za-z0-9_-]{10}/.test(JSON.stringify(rep)),
        "the reports carry the stage and status only: no account id, email or token");
      ok(m.db.weight_log.length > 0 && !m.sb.deleted.has(m.sb.uid) && (await tokenKeys(p)).length === 1, "after the failures nothing local or remote was cleared (still signed in, rows still there)");
      // the real endpoint now: the account and its rows go, the page lands on the home page with the toast
      const before = m.api.log.length;
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      const sent = m.api.log.slice(before);
      ok(new URL(p.url()).pathname === "/" && sent.length === 1 && sent[0].path === "/api/account/delete" && sent[0].status === 200 && /^Bearer ey/.test(sent[0].auth || ""), "trying again: one POST /api/account/delete with the session's token, 200, then the home page");
      ok(!m.log.some((x) => /\/storage\/v1\//.test(x.path)), "Photos off on the server (PHOTOS_LIVE unset): the deletion never touched Storage");
      const leftIn = Object.keys(m.db).filter((t) => Array.isArray(m.db[t]) && m.db[t].some((r) => r.user_id === m.sb.uid));
      ok(m.sb.deleted.has(m.sb.uid) && !leftIn.length, "the account and every row of it are gone, in every table (left: " + (leftIn.join(", ") || "none") + ")");
      ok(/Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")), "the home page says 'Your account and all your data were deleted.'");
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage), q: localStorage.getItem("bm.saveQueue") }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits|^bm\.unblockAt\.|^bm\.resume$|^bm\.pendingDelete$/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)), "nothing of the account is left in this browser (" + left.keys.join(",") + " | " + left.ss.join(",") + ")");
      ok(left.q === null || JSON.parse(left.q).every((x) => x.owner !== m.sb.uid), "unsent saves of the account are gone (" + left.q + ")");
      ok(!calls.some((c) => /delete_my_account|\/storage\/v1\/|admin\/users/.test(c)), "the page itself never calls delete_my_account, Storage or the admin API (" + calls.filter((c) => /rpc|storage|admin/.test(c)).join(", ") + ")");
      ok(!m.errors.length, "deletion with failures: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // after "couldn't finish closing your sign-in" the account is already gone: the next try's 401 means done
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 502, body: { error: "auth_delete_failed", removed: 0 } });   // the automatic second try too
      const r = await tryOnce(p);
      ok(r.text === COPY.signIn, "auth_delete_failed: the sign-in copy");
      m.api.plan.push({ status: 401, body: { error: "unauthorized" } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "the try after it answers 401: treated as finished, signed out, home page");
      await m.ctx.close();
    }
    {
      // the same within one tap: auth_delete_failed, then the automatic second try answers 401 (a server without the
      // local token check): the account is gone, so that is finished too
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 401, body: { error: "unauthorized" } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0 && !m.api.plan.length, "auth_delete_failed then 401 on the automatic second try: finished, signed out, home page");
      await m.ctx.close();
    }
    {
      // a plain 401 without the earlier sign-in failure is a failure (nothing removed), not a success, and is never
      // tried again by itself; nor is any other 4xx, even one that isn't JSON
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      let sent0 = m.api.log.length;
      m.api.plan.push({ status: 401, body: { error: "unauthorized" } });
      const r = await tryOnce(p);
      ok(r.text === COPY.nothing && new URL(p.url()).pathname === "/profile/" && (await tokenKeys(p)).length === 1, "401 on a first try: 'Nothing was removed', still here and signed in");
      ok(m.api.log.length - sent0 === 1, "a 401 is not tried again automatically (" + (m.api.log.length - sent0) + " request)");
      sent0 = m.api.log.length;
      m.api.plan.push({ status: 403, text: "<html><body>Forbidden</body></html>", contentType: "text/html" });
      const r2 = await tryOnce(p);
      ok(r2.text === COPY.nothing && m.api.log.length - sent0 === 1 && !m.sb.deleted.has(m.sb.uid), "a 403 HTML page: 'Nothing was removed', not tried again (" + (m.api.log.length - sent0) + " request)");
      await m.ctx.close();
    }
    {
      // the first answer is a gateway's HTML timeout page (504): the page tries once more by itself, the server says
      // it's done (already:true, the first try had finished the job), and the deletion completes with the usual toast
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; const seen = [];
      await m.ctx.exposeFunction("__repNode", (n, d) => { seen.push([n, d]); });
      await m.ctx.addInitScript(() => { window.BMReport = (n, d) => window.__repNode(n, d); });
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ status: 504, text: "<!doctype html><html><body>An error occurred with your deployment. FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" },
        { status: 200, body: { deleted: true, removed: 0, already: true } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      ok(new URL(p.url()).pathname === "/" && m.api.log.length - sent0 === 2 && m.api.log[sent0].status === 504 && m.api.log[sent0 + 1].status === 200, "504 HTML, then {deleted:true}: two requests, then the home page (" + m.api.log.slice(sent0).map((x) => x.status).join(",") + ")");
      ok(/Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")) && (await tokenKeys(p)).length === 0, "  the success toast, and signed out");
      ok(JSON.stringify(seen) === '[["account_delete_retry",{"stage":"retry","status":504}]]', "  the timed-out first try is reported once, as {stage:'retry', status:504} (" + JSON.stringify(seen) + ")");
      await m.ctx.close();
    }
    {
      // the same against the real endpoint: the first try really deletes the account but the page gets a gateway's 504
      // page; the automatic second try carries a session token (HS256 here) whose account is gone, Auth answers
      // user_not_found, and the server says already:true, so the page finishes (never 'Nothing was removed')
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ run: true, status: 504, text: "<!doctype html><html><body>FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      const sent = m.api.log.slice(sent0), second = (() => { try { return JSON.parse(sent[1].body); } catch { return {}; } })();
      ok(m.sb.deleted.has(m.sb.uid) && sent.length === 2 && sent[0].status === 504 && sent[1].status === 200 && second.already === true, "real endpoint, first answer lost (504 HTML) after the work was done: the second try answers 200 already:true (" + sent.map((x) => x.status + " " + x.body.slice(0, 60)).join(" | ") + ")");
      ok(new URL(p.url()).pathname === "/" && /Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")) && (await tokenKeys(p)).length === 0, "  the success toast on the home page, signed out (not 'Nothing was removed')");
      await m.ctx.close();
    }
    {
      // (P7, copy approved by Tony 2026-12-19) the first answer is unknown (a gateway's 504 HTML page: the first try may
      // have removed photos), the automatic second try fails with removed 0. With Photos on nobody can say nothing was
      // removed, so the 'couldn't confirm' line shows; with Photos off nothing could have been removed: the usual line
      const GATEWAY = { status: 504, text: "<!doctype html><html><body>FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" };
      const unknownThenFail = async (photos, second) => {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        if (!photos) await m.ctx.addInitScript(() => { let v; Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; }, set(x) { if (x && typeof x === "object") x.photos = false; v = x; } }); });
        await openSheet(p, "settings"); await confirm(p);
        const sent0 = m.api.log.length;
        m.api.plan.push(Object.assign({}, GATEWAY), second || { status: 502, body: { error: "delete_failed", removed: 0 } });
        const r = await tryOnce(p);
        const out = { r, n: m.api.log.length - sent0, photos: await p.evaluate(() => window.BMAuth.photos), left: m.api.plan.length, here: new URL(p.url()).pathname, errs: m.errors.slice() };
        await m.ctx.close(); return out;
      };
      let u = await unknownThenFail(true);
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unsure && u.r.enabled && u.n === 2 && !u.left && u.here === "/profile/" && !u.errs.length,
        "Photos on, 504 HTML then {error:'delete_failed', removed:0}: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(false);
      ok(u.photos === false && u.r.shown && u.r.text === COPY.nothing && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos off, 504 HTML then {error:'delete_failed', removed:0}: 'Nothing was removed' as before ('" + u.r.text + "', " + u.n + " requests)");
      // the second try says nothing usable either (a second gateway page, or a 500 with no body): whether the account
      // itself went is unknown, with Photos on or off, so (P7, the lead's copy) the line claims nothing: never 'Nothing was
      // removed' and never "Your account wasn't deleted"
      u = await unknownThenFail(true, Object.assign({}, GATEWAY));
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos on, 504 HTML twice: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(true, { status: 500, body: {} });
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos on, 504 HTML then 500 {}: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(false, Object.assign({}, GATEWAY));
      ok(u.photos === false && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos off, 504 HTML twice: '" + u.r.text + "', not 'Nothing was removed' (" + u.n + " requests)");
    }
    {
      // the device says it is offline (navigator.onLine false) and the request gets no answer: not tried again, the
      // offline copy shows (Playwright still routes requests while offline, so the one try is scripted to get no answer)
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; await report(m.ctx);
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ abort: true }, { status: 200, body: { deleted: true, removed: 0 } });   // the second answer must never be asked for
      await m.ctx.setOffline(true);
      const r = await tryOnce(p);
      const rep = await reports(p);
      await m.ctx.setOffline(false);
      ok(r.text === COPY.offline && r.enabled && m.api.log.length - sent0 === 1 && m.api.plan.length === 1 && JSON.stringify(rep.map((x) => x[1].stage)) === '["network"]', "offline: the offline copy, one request, no second try (" + JSON.stringify(rep.map((x) => x[1])) + ", " + (m.api.log.length - sent0) + " request)");
      await m.ctx.close();
    }
    {
      // window.BMReport throwing never breaks the flow: the copy still shows and the page has no errors
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await m.ctx.addInitScript(() => { window.BMReport = () => { throw new Error("monitor down"); }; });
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 503, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } });
      const r = await tryOnce(p);
      ok(r.text === COPY.nothing && r.enabled && !m.errors.length, "a BMReport that throws: the copy still shows, no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }

    // c) the invite card (signed in, not in the beta): it can delete the account too, with the same flow
    {
      const m = await member(b, { seed: "established", member: false, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      const btn = p.locator(".mb-invite [data-act=acct-delete]");
      const box = await btn.boundingBox().catch(() => null);
      ok((await btn.count()) === 1 && (await btn.textContent()).trim() === "Delete my account and data" && box && box.height >= 48, "invite card: 'Delete my account and data', " + (box ? Math.round(box.height) : 0) + "px tall");
      await openSheet(p, "invite");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      ok(/^This permanently deletes your account and everything in it: /.test(body) && !/Download your data first/.test(body), "invite card: the same warning, without the download link (" + body.slice(0, 80) + "...)");
      await confirm(p);
      const before = m.api.log.length;
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(800);
      ok(m.api.log.length - before === 1 && m.api.log[before].status === 200 && m.sb.deleted.has(m.sb.uid) && !m.db.weight_log.some((r) => r.user_id === m.sb.uid), "invite card: one POST /api/account/delete removes the account and its rows");
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "invite card: signed out, on the home page");
      ok(!m.errors.length, "invite card deletion: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      const m = await member(b, { seed: "established", memberDown: true, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      ok(/couldn.t check your account/i.test(await p.textContent("body")) && (await p.locator("[data-act=acct-delete]").count()) === 0, "the 'couldn't check your account' card has no delete button");
      await m.ctx.close();
    }

    // d) signing out: hooks first (any may cancel), this device only, then nothing of the account stays in this browser
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = [];
      p.on("request", (r) => { if (/\/auth\/v1\/logout/.test(r.url())) calls.push(r.url()); });
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); sessionStorage.setItem("bm.habitsOk." + u, "1");
        localStorage.setItem("bm.weighins", JSON.stringify([{ date: "2026-01-01", weight: 180, unit: "lb" }])); localStorage.setItem("bm.weightSettings", "{}"); localStorage.setItem("bm.resume", "{}"); } }, m.sb.uid);
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.evaluate(() => { window.__order = []; window.BMHabitsBeforeSignOut = () => { __order.push("habits"); };
        BMAuth.beforeSignOut(() => { __order.push("one"); }); BMAuth.beforeSignOut(() => { __order.push("two"); return { cancel: true }; }); BMAuth.beforeSignOut(() => { __order.push("three"); }); });
      await p.click(".mb-btn[data-act=out]"); await sleep(1000);
      const o1 = await p.evaluate(() => __order.slice());
      ok(o1.join(",") === "habits,one,two" && calls.length === 0 && (await tokenKeys(p)).length === 1 && await p.locator(".mb-btn[data-act=out]").isEnabled() && new URL(p.url()).pathname === "/profile/",
        "a before-sign-out hook that cancels: hooks ran in order (" + o1.join(",") + "), still signed in, no sign-out request, the button is back");
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.evaluate(() => { const rec = (x) => { const o = JSON.parse(sessionStorage.getItem("__order") || "[]"); o.push(x); sessionStorage.setItem("__order", JSON.stringify(o)); };
        sessionStorage.removeItem("__order"); window.BMHabitsBeforeSignOut = () => { rec("habits"); }; BMAuth.beforeSignOut(() => { rec("one"); }); BMAuth.beforeSignOut(() => new Promise((r) => setTimeout(() => { rec("two"); r(); }, 50))); });
      await p.click(".mb-btn[data-act=out]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(800);
      const o2 = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__order") || "[]"));
      ok(o2.join(",") === "habits,one,two", "Sign out: Habits' hook ran first, then the registered hooks in the order they were added (" + o2.join(",") + ")");
      ok(calls.length === 1 && /scope=local/.test(calls[0]), "Sign out: one sign-out request for this device only (" + (calls[0] || "none").replace(/^.*\/auth/, "/auth") + ")");
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage) }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits|^bm\.resume$/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)), "after sign-out: no session, Habits keys or resume note left (" + left.keys.join(",") + ")");
      ok(left.keys.includes("bm.weighins") && left.keys.includes("bm.weightSettings"), "after sign-out: this device's own weigh-ins and weight settings stay");
      ok(!m.errors.length, "sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // Supabase can't be reached at sign-out: this browser still forgets the session
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      const r = await p.evaluate(() => BMAuth.signOut());
      ok(r && r.ok === true && (await tokenKeys(p)).length === 0, "sign-out with no connection: the session is removed from this browser anyway " + JSON.stringify(r));
      await m.ctx.close();
    }
    {
      // the Habits page's own Sign out (its "No access" screen) goes through the same sign-out: nothing of Habits stays
      // (testers mode, and this account is not a tester, so /habits/ shows the No access screen)
      const m = await member(b, { seed: "established", reduced: true, mode: "testers", tester: false }); const p = m.page;
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); localStorage.setItem("bm.habits.lv." + u, "x");
        sessionStorage.setItem("bm.habitsOk." + u, "0"); localStorage.setItem("bm.weighins", "[]"); } }, m.sb.uid);
      await p.goto(m.BASE + "/habits/"); await sleep(3000);
      await p.click("[data-act=signout]"); await sleep(2500);
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage) }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)) && left.keys.includes("bm.weighins"),
        "Habits page Sign out: no session or Habits keys left, this device's weigh-ins stay (" + left.keys.join(",") + " | " + left.ss.join(",") + ")");
      ok(!m.errors.length, "Habits sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }

    // e) Download my data: every row of every table, past 1,000 per table, as one JSON file
    {
      const many = () => { const s = SEEDS.established(); s.saved_results = []; for (let i = 0; i < 1500; i++) s.saved_results.push(Object.assign(R.tdee(i % 300), { id: "r-" + String(i).padStart(5, "0"), calculated_at: new Date(Date.now() - i * 3600000).toISOString() }));
        s.weight_log = []; for (let k = 0; k < 1200; k++) s.weight_log.push({ id: "w" + k, user_id: "U", logged_on: day(k), weight: 180 + (k % 7), unit: "lb", note: k === 5 ? "after holiday" : null, tags: k === 5 ? ["travel"] : [], updated_at: new Date().toISOString() });
        s.health_consents = [{ user_id: "U", version: 1, agreed_at: "2026-12-01T10:00:00.000Z" }]; return s; };
      const m = await member(b, { seed: many, tester: true, maxRows: 1000, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const row = p.locator("[data-act=export]"); const box = await require("./lib/hitbox").hitbox(p, "[data-act=export]").catch(() => null);
      ok((await row.textContent()).trim() === "Download my data" && box && box.h >= 48 && box.w >= 48, "Privacy & support: 'Download my data', hit box " + (box ? Math.round(box.w) + "x" + Math.round(box.h) : "none") + " (at least 48x48)");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), row.click()]);
      const file = dl ? JSON.parse(require("fs").readFileSync(await dl.path(), "utf8")) : {};
      ok(dl && /^bodymath-data-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), "the file is bodymath-data-<date>.json (" + (dl && dl.suggestedFilename()) + ")");
      ok((file.saved_results || []).length === 1500 && new Set(file.saved_results.map((x) => x.id)).size === 1500, "all 1,500 saved results are in it (" + (file.saved_results || []).length + ")");
      ok((file.weight_log || []).length === 1200 && file.weight_log.some((w) => w.note === "after holiday" && w.tags[0] === "travel"), "all 1,200 weigh-ins, with notes and tags (" + (file.weight_log || []).length + ")");
      ok(file.format === "bodymath-export-1" && file.profile && file.profile.user_id === m.sb.uid && file.account && file.account.email === "member@example.com", "it has the profile and the account (email)");
      ok(Array.isArray(file.health_consents) && file.health_consents.length === 1 && file.health_consents[0].agreed_at === "2026-12-01T10:00:00.000Z", "the seeded health consent record is in it (" + JSON.stringify(file.health_consents) + ")");
      ok(Array.isArray(file.body_measurements) && Array.isArray(file.progress_photos) && Array.isArray(file.habits) && Array.isArray(file.habit_entries), "with Photos and Habits on: measurements, photo details, habits and check-ins are in it");
      const reads = m.log.filter((x) => x.m === "GET" && (x.path === "/rest/v1/saved_results" || x.path === "/rest/v1/weight_log") && /limit=1000/.test(x.q));
      ok(reads.length >= 4, "read in pages of 1,000 (" + reads.length + " page reads)");
      ok((await p.textContent("#pf-export-status")).trim() === "Your data is downloading.", "the status line says 'Your data is downloading.'");
      ok(!JSON.stringify(file).includes("sb_publishable") && !JSON.stringify(file).includes("access_token"), "no keys or tokens in the file");
      ok(!m.errors.length, "export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // a read fails (a 500: supabase-js itself retries a 503): an error line, a report, and the next try works
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; await report(m.ctx);
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      m.setFail({ "weight_log:GET": { fail: 1, status: 500 } });
      await p.click("[data-act=export]"); await sleep(1500);
      const err = await p.locator("#pf-export-err").isVisible() ? (await p.textContent("#pf-export-err")).trim() : "";
      ok(err === "Couldn't prepare your data. Check your connection and try again." && (await reports(p)).some((x) => x[0] === "export"), "export fails: '" + err + "', reported");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.click("[data-act=export]")]);
      ok(!!dl && !(await p.locator("#pf-export-err").isVisible()), "export: the next try downloads, the error line goes");
      await m.ctx.close();
    }
    {
      // in-app browsers (Instagram): no download link they would block; the file opens in a tab, and the page says how to save it
      const m = await member(b, { seed: "established", reduced: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0" }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const popup = m.ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null);
      let downloaded = false; p.on("download", () => { downloaded = true; });
      await p.click("[data-act=export]"); const tab = await popup; await sleep(800);
      ok((await p.textContent("#pf-export-status")).trim() === "Open this page in Safari or Chrome to download your data." && !downloaded && !!tab, "Instagram's browser: the file opens in a tab, the page says to open it in Safari or Chrome");
      ok(!m.errors.length, "in-app export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // in-app browsers that can share files: the JSON goes to the share sheet (navigator.share({files})), no tab opens
      const m = await member(b, { seed: "established", reduced: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0" }); const p = m.page;
      await m.ctx.addInitScript(() => { window.__shared = []; navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.__shared.push(d.files.map((f) => f.name + ":" + f.type + ":" + f.size)); return Promise.resolve(); }; });
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      let tabs = 0; m.ctx.on("page", () => { tabs++; }); let downloaded = false; p.on("download", () => { downloaded = true; });
      await p.click("[data-act=export]"); await sleep(1500);
      const shared = await p.evaluate(() => window.__shared);
      ok(shared.length === 1 && /^bodymath-data-\d{4}-\d{2}-\d{2}\.json:application\/json:\d+$/.test(shared[0][0]) && !tabs && !downloaded, "Instagram's browser with file sharing: the JSON goes to navigator.share, no tab, no download (" + JSON.stringify(shared) + ")");
      ok(!m.errors.length, "in-app share export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // a keyboard works it like any button: Space as well as Enter, and the address doesn't change
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const tag = await p.evaluate(() => { const r = document.querySelector("[data-act=export]"); return r ? r.tagName + ":" + (r.getAttribute("role") || "") : ""; });
      await p.focus("[data-act=export]");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.keyboard.press(" ")]);
      ok(tag === "BUTTON:" && !!dl && !/#/.test(p.url()), "'Download my data' is a real button: Space downloads, the address stays (" + tag + ", " + p.url().replace(m.BASE, "") + ")");
      await m.ctx.close();
    }
    {
      // every Habits and XP table the account can read is in the file: settings, schedule changes, paused weeks and the
      // weekly bonuses too. An account outside the Habits mode has no Habits or XP rows at all (H7: the XP reward
      // triggers store nothing for it, and every habit_* table answers only inside the mode)
      const seed = () => ({ profiles: [], saved_results: [], weight_log: [],
        habits: [{ id: "h1", user_id: "U", name: "Walk" }], habit_revisions: [{ habit_id: "h1", user_id: "U", effective_from: "2026-01-01", target: 1 }],
        habit_entries: [{ habit_id: "h1", user_id: "U", local_date: "2026-12-01", value: 1 }],
        habit_settings: [{ user_id: "U", time_zone: "Europe/London" }], habit_week_pauses: [{ habit_id: "h1", user_id: "U", week_start: "2026-11-30" }],
        habit_xp_accounts: [{ user_id: "U", xp_from: "2026-01-01" }], habit_xp_awards: [{ user_id: "U", habit_id: "h1", local_date: "2026-12-01", xp: 35, policy: 1 }],
        habit_xp_weeks: [{ user_id: "U", week_start: "2026-11-30", target: 3, bonus: 45, earned: true, policy: 1 }],
        habit_xp_rewards: [{ user_id: "U", kind: "weight", period: "2026-12-01", local_date: "2026-12-01", base: 10, xp: 10, policy: 1 }] });
      for (const tester of [true, false]) {
        const m = await member(b, { seed, tester, noHabits: !tester, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
        const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), p.click("[data-act=export]")]);
        const file = dl ? JSON.parse(require("fs").readFileSync(await dl.path(), "utf8")) : {};
        const want = tester ? ["habit_settings", "habits", "habit_revisions", "habit_entries", "habit_week_pauses", "habit_xp_accounts", "habit_xp_awards", "habit_xp_weeks", "habit_xp_rewards"] : [];
        const missing = want.filter((k) => !(Array.isArray(file[k]) ? file[k].length : file[k]));
        ok(!!dl && !missing.length && (tester || (!("habits" in file) && !Object.keys(file).some((k) => /^habit/.test(k) && (Array.isArray(file[k]) ? file[k].length : file[k])))), (tester ? "Habits tester" : "no Habits") + ": the file has " + (want.join(", ") || "no 'habits' key and no Habits or XP rows") + (missing.length ? " (missing " + missing.join(", ") + ")" : ""));
        if (tester) ok(file.habit_settings && file.habit_settings.time_zone === "Europe/London" && file.habit_xp_rewards[0].kind === "weight", "the Habits settings row and the weigh-in XP are the account's own");
        await m.ctx.close();
      }
    }
    {
      const m = await member(b, { seed: "established", signedIn: false, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      ok((await p.locator("[data-act=export]").count()) === 0, "signed out: no 'Download my data' control");
      await m.ctx.close();
    }
  }


  console.log("16. Stored text is shown as text, never as markup (P8)");
  {
    // the same markup in every free-text field a member can store: the name, a result value, an input and a weigh-in note
    const X = "<img src=x onerror=window.__x=1>";
    const seed = () => {
      const s = SEEDS.established();
      s.profiles[0].display_name = X;
      const t = R.tdee(1); t.id = "r-xss-tdee"; t.results.r_tdee = X; t.inputs.weight = X;
      const pr = R.protein(1); pr.id = "r-xss-pro"; pr.inputs.weight = X;
      s.saved_results = [t, pr].concat(s.saved_results);
      s.weight_log[s.weight_log.length - 1].note = X;
      return s;
    };
    const m = await member(b, { seed, reduced: true }); const p = m.page;
    await p.addInitScript(() => { window.__x = undefined; });
    const state = () => p.evaluate((x) => ({ fired: window.__x !== undefined, img: !!document.querySelector('img[src="x"], img[onerror]'),
      text: document.body.innerText.includes(x) }), X);
    const seen = {};
    const check = async (label, mustShow) => {
      await sleep(300);
      const st = await state();
      seen[label] = st.text;
      ok(!st.fired && !st.img && (!mustShow || st.text), label + ": no element made from stored text, nothing ran" + (mustShow ? ", the text is shown as typed" : "")
        + (st.fired || st.img || (mustShow && !st.text) ? " (fired " + st.fired + ", img " + st.img + ", text " + st.text + ")" : ""));
    };
    await p.goto(m.BASE + "/profile/"); await sleep(2600);
    await check("/profile/ (the name)", true);
    // every history sheet on the home view (stats and goals)
    const hist = await p.locator("[data-hist]").evaluateAll((els) => els.map((e) => e.getAttribute("data-hist")));
    for (const h of hist) {
      await p.click(`[data-hist="${h}"]`).catch(() => {}); await sleep(500);
      await check("/profile/ history sheet " + h, false);
      await p.keyboard.press("Escape"); await sleep(300);
    }
    ok(hist.length > 0, "the home view has history sheets to open (" + hist.join(", ") + ")");
    for (const v of ["goals", "results", "settings", "privacy"]) {
      await p.goto(m.BASE + "/profile/?view=" + v); await sleep(2200);
      await check("/profile/?view=" + v, false);
    }
    // the result sheets on the History list, including the two carrying the markup
    await p.goto(m.BASE + "/profile/?view=results"); await sleep(2200);
    const res = await p.locator(".mb-row[data-res]").evaluateAll((els) => els.map((e) => e.getAttribute("data-res")));
    let shownInSheet = false;
    for (const id of res) {
      await p.click(`.mb-row[data-res="${id}"]`); await sleep(500);
      await check("result sheet " + id, false);
      if (/xss/.test(id) && seen["result sheet " + id]) shownInSheet = true;
      await p.keyboard.press("Escape"); await sleep(300);
    }
    ok(res.includes("r-xss-tdee") && res.includes("r-xss-pro") && shownInSheet, "the result sheets with markup in a value or an input open and show it as text");
    await p.goto(m.BASE + "/profile/character/"); await sleep(2200);
    const nameField = await p.inputValue("#pf-name").catch(() => null);
    await check("/profile/character/", false);
    ok(nameField === X, "the name field holds the stored name as plain text" + (nameField !== X ? " (" + nameField + ")" : ""));
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await check("/trending-weight-tracker/", false);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    await check("/trending-weight-tracker/?view=logbook (the note)", true);
    ok(!m.errors.length, "markup in stored fields: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  console.log("17. Settings and sign-out (P6): this device only, honest results, analytics reset, units, email, legal rows, sizes");
  {
    const { targets48 } = require("./lib/hitbox");
    const KEY = "sb-bmreview-auth-token";
    const tokenKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)));
    const phKeys = (p) => p.evaluate(() => [localStorage, sessionStorage].flatMap((s) => Object.keys(s)).filter((k) => /^ph_/.test(k)));
    const logouts = (p) => { const out = []; p.on("request", (r) => { if (/\/auth\/v1\/logout/.test(r.url())) out.push(r.url()); }); return out; };
    const toastText = (p) => p.evaluate(() => { const t = document.querySelector(".bm-toast"); return t && t.classList.contains("on") ? t.textContent : ""; });
    // a) Settings, no connection at sign-out: the session still leaves this browser, the page goes home signed out and
    //    says so there (the message is carried over the page change). Analytics never loads on Settings (D21-A).
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = logouts(p);
      await p.addInitScript(() => {
        if (/^\/profile/.test(location.pathname)) { let v; Object.defineProperty(window, "posthog", { configurable: true, get: () => v, set: (x) => { v = x; sessionStorage.setItem("__phSeen", location.pathname); } }); }
        if (!sessionStorage.getItem("__hk")) { sessionStorage.setItem("__hk", "1"); localStorage.setItem("bm.habits.draft", "{}"); sessionStorage.setItem("bm.habitsOk.x", "1"); }
      });
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      const before = await p.evaluate(() => typeof window.posthog);
      await p.click(".mb-btn[data-act=out]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      const toast = await toastText(p);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "Settings sign-out offline: on / with no session token left (" + p.url() + ")");
      ok(toast === "Signed out on this device.", "Settings sign-out: the message is shown after the page change ('" + toast + "')");
      ok(await p.evaluate(() => !!window.BMAuth && !BMAuth.user()) && (await p.locator(".bm-acct.in").count()) === 0, "Settings sign-out: home is in the signed-out state");
      ok(calls.length === 1 && /scope=local/.test(calls[0]), "Settings sign-out: one request, this device only (" + (calls[0] || "none").replace(/^.*\/auth/, "/auth") + ")");
      const hk = await p.evaluate(() => ({ l: Object.keys(localStorage).filter((k) => /^bm\.habits/.test(k)), s: Object.keys(sessionStorage).filter((k) => /^bm\.habitsOk\./.test(k)) }));
      ok(!hk.l.length && !hk.s.length, "Settings sign-out: no Habits keys left (" + hk.l.concat(hk.s).join(",") + ")");
      ok(before === "undefined" && !(await p.evaluate(() => sessionStorage.getItem("__phSeen"))) && !(await phKeys(p)).length, "Settings (D21-A): no analytics on the page at any point, and no ph_ keys after sign-out");
      ok(!m.errors.length, "Settings sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // b) Settings: the session can't be removed from this browser: no false 'signed out', the button comes back
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      await p.evaluate((k) => { const rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function (x) { if (x === k) return; return rm.call(this, x); }; }, KEY);
      await p.click(".mb-btn[data-act=out]"); await sleep(1500);
      const toast = await toastText(p);
      ok(new URL(p.url()).pathname === "/profile/" && toast === "Couldn't sign out. Try again." && await p.locator(".mb-btn[data-act=out]").isEnabled(),
        "Settings: when the session stays in this browser, it says so ('" + toast + "') and Sign out works again");
      const still = await p.evaluate((k) => ({ token: !!localStorage.getItem(k), carried: sessionStorage.getItem("bm.toast"), view: !!document.querySelector(".mb-btn[data-act=out]") }), KEY);
      ok(still.token && still.view && !still.carried, "Settings: the session is still here and nothing claims success (Settings stays, no carried message) " + JSON.stringify(still));
      await m.ctx.close();
    }
    // c) the header account menu on a calculator, where analytics loads: one reset(), the message in place, no ph_ keys
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; const calls = logouts(p);
      await p.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.__phReset=0;window.posthog={init(){},register(){},capture(){},reset(){window.__phReset++},get_distinct_id(){return 'anon'}};" }));
      await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2600);
      const loaded = await p.evaluate(() => typeof window.__phReset === "number");
      // a hook that cancels: nothing happens (no request, no message, still signed in)
      await p.evaluate(() => { window.__cancel = true; BMAuth.beforeSignOut(() => (window.__cancel ? { cancel: true } : null)); });
      await p.click(".bm-acct-btn"); await sleep(300); await p.click(".bm-acct-menu [data-act=out]"); await sleep(1000);
      ok(calls.length === 0 && (await tokenKeys(p)).length === 1 && (await toastText(p)) === "" && await p.evaluate(() => window.__phReset === 0),
        "menu: a cancelling hook leaves the session, sends nothing and shows no message");
      await p.evaluate(() => { window.__cancel = false; });
      await p.click(".bm-acct-btn"); await sleep(300); await p.click(".bm-acct-menu [data-act=out]"); await sleep(1200);
      const toast = await toastText(p);
      ok(loaded && await p.evaluate(() => window.__phReset) === 1, "menu sign-out on a calculator: analytics identity reset once (" + (await p.evaluate(() => window.__phReset)) + ")");
      ok(toast === "Signed out on this device." && (await tokenKeys(p)).length === 0 && new URL(p.url()).pathname === "/calorie-calculator-tdee/", "menu sign-out: '" + toast + "' in place, no session left");
      ok(calls.length === 1 && /scope=local/.test(calls[0]) && !(await phKeys(p)).length, "menu sign-out: this device only, no ph_ storage keys");
      ok(!m.errors.length, "menu sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // d) the units switch: disabled while saving, focus stays, an honest revert when the save fails
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      m.setSlow(1200); m.setFail({ "profiles:POST": 1, "profiles:PATCH": 1 });
      await p.focus("[data-unit=kg]"); await p.keyboard.press("Enter"); await sleep(250);
      const mid = await p.evaluate(() => ({ dis: [...document.querySelectorAll("[data-unit]")].map((x) => x.getAttribute("aria-disabled")), kg: document.querySelector("[data-unit=kg]").getAttribute("aria-pressed") }));
      await p.evaluate(() => document.querySelector("[data-unit=lb]").click());   // a second tap while saving (focus stays on kg)
      await sleep(1800); m.setSlow(0);
      const after = await p.evaluate(() => ({ lb: document.querySelector("[data-unit=lb]").getAttribute("aria-pressed"), kg: document.querySelector("[data-unit=kg]").getAttribute("aria-pressed"), act: document.activeElement && document.activeElement.dataset.unit, dis: [...document.querySelectorAll("[data-unit]")].map((x) => x.getAttribute("aria-disabled")) }));
      ok(mid.dis.join() === "true,true" && mid.kg === "true", "units: both buttons disabled while saving (" + mid.dis.join() + ")");
      ok(after.lb === "true" && after.kg === "false", "units: a failed save goes back to lb (lb " + after.lb + ", kg " + after.kg + ")");
      ok((await toastText(p)) === "Couldn't change units. Check your connection and try again.", "units: the failure message ('" + (await toastText(p)) + "')");
      ok(after.act === "kg" && after.dis.every((x) => x !== "true"), "units: focus stays on the units button (" + after.act + ") and the switch works again");
      const posts = m.log.filter((x) => x.path === "/rest/v1/profiles" && (x.m === "POST" || x.m === "PATCH")).length;
      ok(posts === 1, "units: a tap while saving sends nothing more (" + posts + " write)");
      await p.keyboard.press("Enter"); await sleep(900);
      ok(await p.getAttribute("[data-unit=kg]", "aria-pressed") === "true" && m.db.profiles[0].preferred_unit === "kg" && /Weights will show in kg/.test(await toastText(p)), "units: trying again saves kg");
      ok(!m.errors.length, "units: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // e) who is signed in, as text (an address with markup in it stays text)
    for (const [prov, how] of [["google", "Signed in with Google"], ["email", "Signed in with email"]]) {
      const m = await member(b, { seed: "established", reduced: true, provider: prov, email: "<b>x</b>@example.com" }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const t = await p.evaluate(() => { const e = document.querySelector("#pf-signedin"); return e ? { text: e.textContent, b: e.querySelectorAll("b").length } : null; });
      ok(t && t.text === how + " \u00b7 <b>x</b>@example.com" && t.b === 0, "Settings shows '" + how + " · <email>' as text (" + (t && t.text) + ")");
      await m.ctx.close();
    }
    // f) 48px targets on Settings and Privacy & support; the legal rows link the agreed pages, which exist
    for (const w of [390, 1280]) {
      const m = await member(b, { seed: "established", reduced: true, width: w, dpr: 1 }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const s = await targets48(p, "#profile");
      const named = s.boxes.filter((x) => /lb'|kg'|sign out|delete account/i.test(x.name)).length;
      const unitOverlap = s.overlaps.filter((o) => o.some((n) => /'(lb|kg)'/.test(n)));
      ok(!s.small.length && named >= 4 && !unitOverlap.length, w + "px Settings: every control at least 48x48 (units, Sign out, Delete account) " + s.small.join("; "));
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const v = await targets48(p, "#profile", { inlineExpected: [".mb-foot a"] });
      ok(!v.small.length, w + "px Privacy & support: every row at least 48x48 " + v.small.join("; "));
      if (w === 390) {
        const L = await p.evaluate(() => ({ want: [BMLegal.PRIVACY_URL, BMLegal.HEALTH_DATA_URL, BMLegal.TERMS_URL], got: [...document.querySelectorAll("#profile a[data-legal]")].map((a) => a.getAttribute("href")) }));
        ok(L.got.join() === L.want.join() && L.want.join() === "/privacy/,/consumer-health-data/,/terms/", "Privacy & support links exactly the legal pages from BMLegal (" + L.got.join(", ") + ")");
        const codes = []; for (const u of L.got) codes.push((await p.request.get(m.BASE + u)).status());
        ok(codes.length === 3 && codes.every((c) => c === 200), "each legal page answers 200 (" + codes.join(",") + ")");
        const rows = await p.$$eval("#profile .mb-list .mb-row", (els) => els.map((e) => e.textContent.trim()));
        ok(rows.indexOf("Download my data") >= 0 && rows.indexOf("Privacy policy") > rows.indexOf("Download my data"), "the legal rows sit with Download my data (" + rows.join(" | ") + ")");
        const copy = await p.textContent("#profile .mb-card");
        ok(/saved results/i.test(copy) && /weigh-ins with their notes and tags/i.test(copy) && /goals/i.test(copy) && /name and character/i.test(copy), "Privacy & support lists what the account keeps (results, weigh-ins with notes and tags, goals, name and character)");
      }
      ok(!m.errors.length, w + "px: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // g) 'Download all photos' (the photo zip on /progress-photos/) sits right after Download my data, only when Photos
    //    is on: the test site (staging, BMAuth.photos true) has it; the live site with accounts on and Photos off doesn't
    for (const [what, opt, want] of [["test site, Photos on", {}, true], ["live site, accounts on, Photos off", { live: true }, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const r = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("#profile .mb-list .mb-row")];
        const i = rows.findIndex((e) => e.textContent.trim() === "Download all photos");
        const d = rows.findIndex((e) => e.textContent.trim() === "Download my data");
        return { photos: !!(window.BMAuth && BMAuth.photos), i, d, href: i >= 0 ? rows[i].getAttribute("href") : null, n: document.querySelectorAll("#profile .mb-row").length };
      });
      ok(r.photos === want && r.d >= 0 && (want ? r.i === r.d + 1 && r.href === "/progress-photos/#pp-zip" : r.i === -1),
        "Privacy & support, " + what + ": 'Download all photos' " + (want ? "right after Download my data, linking /progress-photos/#pp-zip" : "is not shown") + " " + JSON.stringify(r));
      ok(!m.errors.length, what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // h) (P6, Photos hook) Settings > Your data: 'Withdraw photo consent' only when Photos is on; it calls
    //    BMPhotos.withdrawConsent(A) when the photo module is on the page, else it links to /progress-photos/
    for (const [what, opt, want, stub] of [["Photos on, no photo module", {}, true, false], ["Photos on, BMPhotos.withdrawConsent present", {}, true, true], ["live site, Photos off", { live: true }, false, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      if (stub) await p.addInitScript(() => { window.BMPhotos = Object.assign(window.BMPhotos || {}, { withdrawConsent: (a) => { (window.__wd = window.__wd || []).push(a === window.BMAuth); return Promise.resolve(true); } }); });
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const row = p.locator("#profile .mb-list .mb-row", { hasText: "Withdraw photo consent" });
      const n = await row.count();
      const inData = n ? await row.evaluate((e) => { const l = e.closest(".mb-list"), h = l && l.previousElementSibling; return !!h && h.textContent.trim() === "Your data"; }) : false;
      if (!want) { ok(n === 0, "Settings, " + what + ": no 'Withdraw photo consent' row (" + n + ")"); }
      else {
        const href = n ? await row.getAttribute("href") : null;
        ok(n === 1 && inData && href === "/progress-photos/", "Settings, " + what + ": a 'Withdraw photo consent' row under Your data, linking /progress-photos/ (" + n + ", " + href + ")");
        // the photos page asks photo_usage once its list loads (F5); members-harness.js keeps no photo routes (F12), so
        // this case answers it here: none used, with tests/fake-supabase.js's limits
        if (!stub) await p.route("**/rest/v1/rpc/photo_usage", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sessions: 0, files: 0, bytes: 0, limits: { sessions: 1100, files: 10000, bytes: 5368709120 } }) }));
        if (n) { await row.click(); await sleep(900); }
        const at = new URL(p.url()).pathname, calls = await p.evaluate(() => window.__wd || null).catch(() => null);
        if (stub) ok(at === "/profile/" && JSON.stringify(calls) === "[true]", "Settings, " + what + ": the row calls BMPhotos.withdrawConsent(BMAuth) once and stays on the page (" + at + ", " + JSON.stringify(calls) + ")");
        else ok(at === "/progress-photos/", "Settings, " + what + ": the row opens /progress-photos/, where the button is (" + at + ")");
      }
      ok(!m.errors.length, "withdraw row, " + what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // i) (P6, Photos hook) What gets saved? names measurements and progress photos with their dates, only when Photos is on
    for (const [what, opt, want] of [["Photos on", {}, true], ["live site, Photos off", { live: true }, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const copy = ((await p.textContent("#profile .mb-card").catch(() => "")) || "").replace(/\s+/g, " ");
      const has = copy.includes("Measurements and progress photos, if you use them, with their dates.");
      ok(want ? has && !/With progress photos on/.test(copy) : !has && !/photos|measurements/i.test(copy),
        "What gets saved?, " + what + ": " + (want ? "says 'Measurements and progress photos, if you use them, with their dates.'" : "says nothing about photos or measurements") + " (" + copy.slice(0, 400) + ")");
      ok(!m.errors.length, "kept-data line, " + what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // j) (P6, C34) Health data consent row in Settings > Your data: only when X6's BMAuth.hasHealthConsent and
    //    BMAuth.withdrawHealthConsent exist. Without them nothing renders; with them and consent given, the row says
    //    'Health data consent: On · Withdraw' (48px) and a tap calls BMAuth.withdrawHealthConsent() once
    {
      const hcRow = (p) => p.evaluate(() => [...document.querySelectorAll("#profile .mb-row")].filter((r) => /health data consent/i.test(r.textContent)).map((r) => ({ t: r.textContent.replace(/\s+/g, " ").trim(), h: r.getBoundingClientRect().height, act: r.getAttribute("data-act"), tag: r.tagName })));
      // without X6's functions (taken off BMAuth as auth.js sets it): no row, and nothing about health consent anywhere on Settings
      {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        await m.ctx.addInitScript(() => { let v; Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; },
          set(x) { if (x && typeof x === "object") { delete x.hasHealthConsent; delete x.withdrawHealthConsent; } v = x; } }); });
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
        const fns = await p.evaluate(() => ({ has: typeof BMAuth.hasHealthConsent, wd: typeof BMAuth.withdrawHealthConsent }));
        const rows = await hcRow(p), txt = (await p.textContent("#profile")) || "";
        ok(fns.wd !== "function" && !rows.length && !/health data consent/i.test(txt), "Settings without BMAuth.withdrawHealthConsent: no health data consent row (" + JSON.stringify(fns) + ", " + rows.length + " rows)");
        ok(!m.errors.length, "health consent row absent: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      // with X6's functions stubbed in (installed on BMAuth as auth.js defines it)
      const withStub = async (consent, onlyHas, rejects) => {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        await m.ctx.addInitScript(([consent, onlyHas, rejects]) => {
          window.__hc = { consent, withdrawn: 0 }; window.__rep = []; window.BMReport = (n, d) => window.__rep.push([n, d]); let v;
          Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; }, set(x) {
            if (x && typeof x === "object") {
              x.hasHealthConsent = () => Promise.resolve(window.__hc.consent);
              if (onlyHas) delete x.withdrawHealthConsent;
              else x.withdrawHealthConsent = () => { window.__hc.withdrawn++; if (rejects) return Promise.reject(new TypeError("Failed to fetch")); window.__hc.consent = false; return Promise.resolve(true); };
            }
            v = x; } });
        }, [consent, !!onlyHas, !!rejects]);
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
        return m;
      };
      {
        const m = await withStub(true); const p = m.page;
        const rows = await hcRow(p);
        ok(rows.length === 1 && rows[0].t === "Health data consent: On \u00b7 Withdraw" && rows[0].act === "hc-withdraw" && rows[0].h >= 48,
          "consent given: Settings shows 'Health data consent: On \u00b7 Withdraw', " + (rows[0] ? Math.round(rows[0].h) : 0) + "px tall (" + JSON.stringify(rows) + ")");
        ok(await p.evaluate(() => !!document.querySelector("#profile .mb-list [data-act=hc-withdraw]") && document.querySelector("[data-act=hc-withdraw]").closest(".mb-list").textContent.includes("Privacy & support")), "  it sits in the Your data list with the other data rows");
        await p.click("#profile [data-act=hc-withdraw]", { timeout: 3000 }).catch(() => {}); await sleep(800);
        const st = await p.evaluate(() => window.__hc);
        ok(st.withdrawn === 1, "tap: BMAuth.withdrawHealthConsent() is called once (" + st.withdrawn + ")");
        ok(!(await hcRow(p)).length && new URL(p.url()).pathname === "/profile/", "after withdrawing, the row is gone (consent is off) and Settings stays");
        ok(!m.errors.length, "health consent row: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      {
        // (P6) withdrawing fails (no answer): the row stays, the button works again, the network line says so, one report
        const m = await withStub(true, false, true); const p = m.page;
        await p.click("#profile [data-act=hc-withdraw]", { timeout: 3000 }).catch(() => {}); await sleep(800);
        const st = await p.evaluate(() => ({ n: window.__hc.withdrawn, toast: ((document.querySelector(".bm-toast.on") || {}).textContent || "").trim(),
          rep: window.__rep.filter((r) => r[0] === "health_consent_withdraw"), dis: (document.querySelector("#profile [data-act=hc-withdraw]") || {}).disabled }));
        ok(st.n === 1 && st.toast === "Couldn\u2019t reach Bodymath. Check your connection and try again.", "withdraw fails: the toast is the network line (" + JSON.stringify(st.toast) + ", " + st.n + " call)");
        ok((await hcRow(p)).length === 1 && st.dis === false, "withdraw fails: the row stays and its button works again (disabled: " + st.dis + ")");
        ok(st.rep.length === 1 && st.rep[0][1].stage === "withdraw", "withdraw fails: one health_consent_withdraw report (" + JSON.stringify(st.rep) + ")");
        ok(!m.errors.length, "withdraw fails: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      {
        const m = await withStub(false); const p = m.page;
        ok(!(await hcRow(p)).length, "consent not given: no row");
        await m.ctx.close();
      }
      {
        const m = await withStub(true, true); const p = m.page;
        ok(!(await hcRow(p)).length, "hasHealthConsent without withdrawHealthConsent: no row");
        await m.ctx.close();
      }
    }
  }

  console.log("18. Editing your profile (P4): keyboard, in-place choices, leave guard, draft, name rules");
  {
    // two clothing items for Tiny, so the clothing slots are real radio groups
    const items = "window.BM_CHARACTER_ITEMS=[{id:'cap-red',slot:'hat',name:'Red cap',art:{tiny:{x:6,y:0,rows:['..OOOO..'],colors:{}}}},{id:'tee-blue',slot:'top',name:'Blue tee',art:{tiny:{x:6,y:12,rows:['OOOO'],colors:{}}}}];";
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await m.ctx.route("**/assets/js/character-items.js", (r) => r.fulfill({ contentType: "application/javascript", body: items }));
    const act = () => p.evaluate(() => { const e = document.activeElement; return e === document.body ? "BODY" : e.tagName + JSON.stringify(Object.assign({}, e.dataset)) + (e.id ? "#" + e.id : ""); });
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    ok((await p.title()) === "Edit profile | Bodymath.io", "the page title is 'Edit profile | Bodymath.io'");
    await p.focus("#pf-name"); await p.keyboard.press("Tab");
    let a = await act();
    ok(/"char":"tiny"/.test(a) && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "true", "Tab into the Character group lands on the checked character (" + a + ")");
    const stops = await p.$$eval(".pf-picks [role=radio]", (els) => els.map((e) => e.tabIndex));
    ok(stops.filter((t) => t === 0).length === 1, "the Character group is one tab stop (" + stops.join(",") + ")");
    const canvases = await p.$$eval("#pf-avatar canvas", (c) => c.length);
    await p.keyboard.press("ArrowRight"); await sleep(300);
    a = await act();
    ok(/"char":"kiki"/.test(a) && (await p.getAttribute("[data-char=kiki]", "aria-checked")) === "true" && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "false", "ArrowRight chooses the next character; focus stays on it (" + a + ")");
    await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft"); await sleep(300);
    a = await act(); ok(/"char":"oobi"/.test(a) && (await p.getAttribute("[data-char=oobi]", "aria-checked")) === "true", "ArrowLeft wraps from the first to the last (" + a + ")");
    await p.keyboard.press("Home"); await sleep(300);
    a = await act(); ok(/"char":"tiny"/.test(a), "Home goes to the first character (" + a + ")");
    // a colour chip: Enter chooses it in place; focus stays and the name field is untouched
    await p.fill("#pf-name", "Draft name");
    const chip = p.locator(".pf-chips[role=radiogroup]").first().locator("[role=radio][aria-checked=false]").first();
    const val = await chip.getAttribute("data-val"), opt = await chip.getAttribute("data-opt");
    await p.evaluate(() => { document.querySelector("#pf-name").dataset.mark = "same"; });
    await chip.focus(); await p.keyboard.press("Enter"); await sleep(250);
    a = await act();
    ok(a.indexOf('"opt":"' + opt + '"') > -1 && a.indexOf('"val":"' + val + '"') > -1 && (await p.getAttribute(`[data-opt="${opt}"][data-val="${val}"]`, "aria-checked")) === "true", "Enter on a colour chip chooses it and focus stays on it (" + a + ")");
    ok((await p.evaluate(() => document.querySelector("#pf-name").dataset.mark)) === "same" && (await p.inputValue("#pf-name")) === "Draft name", "a colour choice updates in place: the name field is the same element, its value kept");
    ok(canvases >= 1 && (await p.$$eval("#pf-avatar canvas", (c) => c.length)) === canvases, "the character is redrawn in its own box (no full-page redraw)");
    const groups = await p.$$eval("[role=radiogroup]", (gs) => gs.map((g) => g.getAttribute("aria-label") || (document.getElementById(g.getAttribute("aria-labelledby")) || {}).textContent || ""));
    ok(groups.includes("Character") && groups.includes("Hat") && groups.includes("Top") && groups.every(Boolean), "every group is a named radio group (" + groups.join(", ") + ")");
    ok(await p.getByRole("radiogroup", { name: "Hat" }).count() === 1 && await p.getByRole("radiogroup", { name: "Hat" }).getByRole("radio").count() === 2, "the Hat slot is a radio group named 'Hat' (None, Red cap)");
    await p.focus("[data-slot=hat][data-val='']"); await p.keyboard.press("ArrowRight"); await sleep(250);
    a = await act(); ok(/"slot":"hat","val":"cap-red"/.test(a) && (await p.getAttribute("[data-slot=hat][data-val=cap-red]", "aria-checked")) === "true", "ArrowRight in the Hat slot chooses Red cap (" + a + ")");
    ok(!m.errors.length, "keyboard: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  for (const width of [390, 360]) {
    const { targets48 } = require("./lib/hitbox");
    const PT = require("./lib/pending").pendingTracker(ok, "members");   // controls waiting on approval A3b / A3c, with a stale check
    const m = await member(b, { seed: "established", width, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    const r = PT.note(await targets48(p, ":is(#profile, .site-header)", { pending: PT.list }));
    ok(r.boxes.length > 5 && !r.small.length, width + " character: every control is at least 48px (" + r.boxes.length + (r.pendingSmall.length ? "; pending: " + r.pendingSmall.join(" | ") : "") + ")" + (r.small.length ? " small: " + r.small.join(" | ") : ""));
    ok(!r.overlaps.length, width + " character: no two hit boxes overlap" + (r.overlaps.length ? " " + r.overlaps.map((x) => x.join(" / ")).join(" | ") : ""));
    PT.stale(width + " character");
    await m.ctx.close();
  }
  {
    // the leave guard on every in-site exit, then none after Save
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Unsaved");
    ok(/Unsaved changes/.test(await p.textContent(".pf-dirty")), "a change shows 'Unsaved changes' next to Save");
    for (const [label, sel] of [["Back", ".site-header .mb-back"], ["Settings gear", ".site-header .mb-gear"], ["a tab", ".mb-tab:has-text('Weight')"], ["the wordmark", ".site-header .brand-mark"]]) {
      await p.click(sel); await sleep(300);
      const t = await p.locator("dialog.mb-sheet[open] h2").textContent().catch(() => "");
      ok(t === "Discard your changes?" && /\/profile\/character\/$/.test(p.url()), label + ": opens 'Discard your changes?' and stays (" + t + ")");
      await p.click("dialog.mb-sheet[open] [data-act=leave-keep]"); await sleep(300);
      ok((await p.inputValue("#pf-name")) === "Unsaved" && !(await p.locator("dialog.mb-sheet[open]").count()), label + ": Keep editing keeps the value");
    }
    await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "Unsaved", "saved");
    ok((await p.textContent(".bm-toast").catch(() => "")).trim() === "Profile saved.", "a name-only save says 'Profile saved.'");
    ok(!(await p.textContent(".pf-dirty")).trim(), "after Save: no 'Unsaved changes'");
    await p.click(".site-header .mb-back"); await sleep(1200);
    ok(/\/profile\/$/.test(p.url()) && !(await p.locator("dialog.mb-sheet[open]").count()), "after Save: Back leaves without asking (" + p.url() + ")");
    // Discard in the sheet: leaves, and the draft is gone
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Throw away");
    await p.click(".mb-tab:has-text('Weight')"); await sleep(300);
    await p.click("dialog.mb-sheet[open] [data-act=leave-discard]"); await sleep(1600);
    const left = await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.indexOf("bm.charDraft.") === 0));
    ok(/trending-weight-tracker/.test(p.url()) && !left.length && m.db.profiles[0].display_name === "Unsaved", "Discard: goes to the tab, drops the draft, saves nothing");
    ok(!m.errors.length, "leave guard: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // the draft survives leaving the site and coming back; Discard brings back the saved name
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    p.on("dialog", (d) => d.accept().catch(() => {}));      // beforeunload (best effort) may ask; the draft is what keeps the edit
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Draft kept"); await p.click("[data-char=kiki]"); await sleep(300);
    await p.goto(m.BASE + "/"); await sleep(1200);
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    ok((await p.inputValue("#pf-name")) === "Draft kept" && (await p.getAttribute("[data-char=kiki]", "aria-checked")) === "true", "back on the page: the name and character draft are restored");
    ok(/Unsaved changes restored\./.test(await p.textContent(".pf-restore").catch(() => "")), "it says 'Unsaved changes restored.'");
    await p.click(".pf-restore [data-act=discard]"); await sleep(400);
    ok((await p.inputValue("#pf-name")) === "Alex" && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "true" && !(await p.locator(".pf-restore").count()), "Discard brings back the saved name and character");
    ok((await p.evaluate(() => document.activeElement && document.activeElement !== document.body)), "after Discard, focus is not lost");
    ok(!(await p.evaluate(() => Object.keys(sessionStorage).some((k) => k.indexOf("bm.charDraft.") === 0))), "Discard clears the draft");
    ok(!m.errors.length, "draft: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // name rules on the client: NFC, no control or direction characters, nothing left means no name
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    const setName = (v) => p.evaluate((x) => { const f = document.querySelector("#pf-name"); f.value = x; f.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await setName("\u202Eevil\u0007"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "evil", "'\\u202Eevil\\u0007' saves 'evil' (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await setName("\u202E\u0007"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === null, "'\\u202E\\u0007' saves no name (null) (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await setName("Jose\u0301 \uD83D\uDCAA"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "Jos\u00e9 \uD83D\uDCAA", "accents are stored composed (NFC), emoji kept (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await p.goto(m.BASE + "/profile/?view=goals"); await sleep(2200);
    ok(/To clear a goal, open it in Your stats and delete its saves\./.test(await p.textContent("#profile")), "Current goals says how to clear a goal");
    ok(!m.errors.length, "name rules: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  console.log("19. Time zones (P11): today's weigh-in, 'logged today' and History dates in UTC, Kiritimati (UTC+14) and Los Angeles");
  {
    // the person's own calendar day decides 'today', so each zone's seeds are computed in that zone
    const zoneISO = (tz, ms) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
    const zoneDay = (tz, k) => { const [y, mo, d] = zoneISO(tz, Date.now()).split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d - k)).toISOString().slice(0, 10); };
    const zoneLabel = (tz, ms) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(ms);
    const wrow = (date, w) => ({ id: "tz-" + date, user_id: "U", logged_on: date, weight: w, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const now = new Date(), U = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 3);
    const T1 = U + 5 * 3600000, T2 = U + 11 * 3600000;   // 05:00 and 11:00 UTC, three days ago: different days in some zones
    for (const tz of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      const seed = (withToday) => () => { const s = SEEDS.notToday();
        s.weight_log = []; for (let k = withToday ? 0 : 1; k <= 10; k++) s.weight_log.push(wrow(zoneDay(tz, k), +(200 + k * 0.3).toFixed(1)));
        s.saved_results = [Object.assign(R.tdee(3), { id: "tz-a", calculated_at: new Date(T1).toISOString() }), Object.assign(R.protein(3), { id: "tz-b", calculated_at: new Date(T2).toISOString() })];
        return s; };
      // a) a weigh-in dated the zone's today: 'logged today', with Edit for that date
      {
        const m = await member(b, { seed: seed(true), timezoneId: tz, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/"); await sleep(2400);
        const c = await p.evaluate(() => { const l = document.querySelector("#mb-wcard .mb-logged"); return { text: l ? l.textContent : "", date: l && l.querySelector("[data-act=log]") ? l.querySelector("[data-act=log]").dataset.date : null, today: window.BMProfile.todayISO() }; });
        ok(/logged today/i.test(c.text) && c.date === zoneDay(tz, 0) && c.today === zoneDay(tz, 0), tz + ": a weigh-in on the zone's today (" + zoneDay(tz, 0) + ") shows 'logged today' with Edit for that date (" + JSON.stringify(c) + ")");
        // b) History dates follow the zone
        await p.goto(m.BASE + "/profile/?view=results"); await sleep(2400);
        const got = await p.evaluate(() => ({ a: (document.querySelector('.mb-row[data-res="tz-a"] small') || {}).textContent, b: (document.querySelector('.mb-row[data-res="tz-b"] small') || {}).textContent }));
        const want = { a: zoneLabel(tz, T1), b: zoneLabel(tz, T2) };
        ok(got.a === want.a && got.b === want.b, tz + ": History dates are the zone's days (" + JSON.stringify(got) + ", expected " + JSON.stringify(want) + ")");
        ok(!m.errors.length, tz + ": no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      // c) the last weigh-in was the zone's yesterday: Log today's weight saves the zone's today
      {
        const m = await member(b, { seed: seed(false), timezoneId: tz, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/"); await sleep(2400);
        ok(!(await p.locator("#mb-wcard .mb-logged").count()) && /Log today/.test(await p.textContent("#mb-wcard [data-act=log]").catch(() => "")), tz + ": with the last weigh-in on the zone's yesterday, the card offers Log today's weight");
        await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "199.4"); await submitLog(p); await sleep(1400);
        const row = m.db.weight_log.find((w) => +w.weight === 199.4);
        ok(row && row.logged_on === zoneDay(tz, 0) && /logged today/i.test(await p.textContent("#mb-wcard").catch(() => "")), tz + ": today's weigh-in is dated the zone's today (" + (row && row.logged_on) + " = " + zoneDay(tz, 0) + ") and the card says logged today");
        ok(!m.errors.length, tz + ": no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
    }
  }
  console.log("XP toasts on the live site (H4): layout.js's XP switch (BM_XP_ON) on, the database decides who earns");
  for (const habitsUser of [true, false]) {
    // a weigh-in on www.bodymath.io with the switch on: '+10 XP · Weight logged' for a Habits user; nothing for an account
    // whose habit_xp_state answers 'habits unavailable'
    const m = await member(b, { live: true, xpOn: true, weightXp: true, seed: "notToday", mode: "testers", tester: habitsUser, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const sw = await p.evaluate(() => window.BM_XP_ON);
    const seen = []; await p.exposeFunction("__xpSeen", (t) => seen.push(t));
    await p.evaluate(() => { new MutationObserver(() => { const t = document.querySelector(".bm-toast.on"); if (t) window.__xpSeen(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); });
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.4"); await submitLog(p); await sleep(2500);
    const xpRpc = m.log.filter((x) => x.path === "/rest/v1/rpc/habit_xp_state").length, saved = rowsFor(m.db, today()).length;
    if (habitsUser) ok(sw === true && saved === 1 && seen.some((t) => /\+10 XP · Weight logged/.test(t)), "live, XP switch on, a Habits user: the weigh-in shows '+10 XP · Weight logged' (" + JSON.stringify(seen) + ")");
    else ok(sw === true && saved === 1 && xpRpc > 0 && !seen.some((t) => /XP/.test(t)), "live, XP switch on, 'habits unavailable': saved, asked, and no XP toast (" + JSON.stringify(seen) + ")");
    await m.ctx.close();
  }
  {
    // the switch off (the default): the live site never asks for XP
    const m = await member(b, { live: true, weightXp: true, seed: "notToday", mode: "testers", tester: true, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.4"); await submitLog(p); await sleep(2000);
    ok(await p.evaluate(() => window.BM_XP_ON) === false && rowsFor(m.db, today()).length === 1 && !m.log.some((x) => x.path === "/rest/v1/rpc/habit_xp_state"), "live, XP switch off: saved, and habit_xp_state is never asked");
    await m.ctx.close();
  }

  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
