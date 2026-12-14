// Members beta (private preview): access states, saving and recovery, account boundaries, privacy, motion and layout.
// Synthetic data on an in-memory stand-in for the staging database (tests/members-harness.js). Never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/members.browser.js
const { chromium } = require("playwright");
const { member, SEEDS, day, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => day(0);

async function openLog(p) { await p.locator("[data-act=log], [data-act=sheet]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form", { timeout: 5000 }); await sleep(700); }
async function submitLog(p) { await p.click("dialog.mb-sheet[open] button[type=submit]"); }
const rowsFor = (db, d) => db.weight_log.filter((w) => w.logged_on === d);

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
    const hab = await m.page.locator(".mb-habrow").textContent().catch(() => "");
    ok(/1\/2/.test(hab), "allowlisted: Today's habits shows the real count (" + hab.replace(/\s+/g, " ").trim() + ")");
    await m.ctx.close();
  }

  console.log("2. Weigh-ins: first, same day, second day, units, past date, notes, deletion");
  {
    const m = await member(b, { seed: "empty" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    ok(/Welcome, Alex/.test(await p.textContent(".mb-hero")) && await p.locator("[data-act=log][data-mode=first]").count() > 0, "empty account: Welcome and Log my first weight, no fake chart");
    ok(!(await p.locator(".mb-spark, .mb-habrow").count()), "empty account: no fake chart, no placeholder streaks");
    await openLog(p);
    ok(/Your first weigh-in/.test(await p.textContent("dialog.mb-sheet[open] h2")), "first weigh-in sheet");
    await p.fill("dialog.mb-sheet[open] input[name=w]", "207.8"); await p.fill("#mb-note", "Start"); await submitLog(p); await sleep(1300);
    ok(rowsFor(m.db, today()).length === 1 && +rowsFor(m.db, today())[0].weight === 207.8 && rowsFor(m.db, today())[0].note === "Start", "first weigh-in saved with its note");
    ok(/Weight logged/.test(await p.textContent(".mb-page")), "profile confirms: Weight logged (mockup 14)");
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
    await p.click("[data-act=local-skip]"); await sleep(600);
    ok(!m.db.weight_log.length && !(await p.evaluate(() => localStorage.getItem("bm.weighins"))), "Skip: removed from this device, nothing uploaded");
    await m.ctx.close();
    const m2 = await member(b, { seed: "empty", local }); const p2 = m2.page;
    await p2.goto(m2.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p2.click("[data-act=local-add]"); await sleep(1800);
    ok(m2.db.weight_log.length === 1 && m2.db.weight_log[0].logged_on === day(3), "Add to my account: uploaded once, to this account");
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
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2000);
    const ph = JSON.stringify(await p.evaluate(() => window.__ph || []));
    ok(ph.length > 20, "analytics did load and record events (" + JSON.parse(ph).length + " calls)");
    ok(!/203\.7|secret-note-xyz|Alex|member@example\.com/.test(ph), "analytics calls carry no weight, note, name or email");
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

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
