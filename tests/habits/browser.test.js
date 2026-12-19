// Habits browser tests: classic/demo layout (the demo backend, window.__BM_HABITS_CLASSIC). The member layout that
// signed-in users see is tested in tests/habits/member.browser.js. Needs Playwright and the site served locally:
//   python3 -m http.server 8765   (in the repo), then   node tests/habits/browser.test.js
// The server side is replaced by tests/habits/fake-backend.js (injected before the page's scripts) and
// /api/habits/env is answered by the test, so nothing talks to a real project. Access rules themselves are
// tested against a real database in tests/habits/db.test.js and api.test.mjs.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const BASE = process.env.BASE || "http://localhost:8765";
const FAKE = fs.readFileSync(path.join(__dirname, "..", "..", "assets/js/habits/demo-backend.js"), "utf8");
const ENV_ON = 'window.BM_HABITS_ENV = {"enabled":true,"supabaseUrl":"test","supabaseKey":"test","vapidPublicKey":"BAx","pushReady":true};';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a Wednesday, midday in Los Angeles; HABITS_TEST_NOW (ISO time) runs the suite on another day
const NOW = new Date(process.env.HABITS_TEST_NOW || "2026-12-16T20:00:00Z");
if (isNaN(NOW)) throw new Error("HABITS_TEST_NOW is not a date");
const PHONE = devices["iPhone 13"], DESK = { viewport: { width: 1280, height: 900 } };

async function open(b, o = {}) {
  const ctx = await b.newContext({ ...(o.device || PHONE), timezoneId: o.tz || "America/Los_Angeles", ...(o.ctx || {}) });
  // the page's clock starts at a fixed moment (then runs on), so the checks never depend on the real day of the week
  await ctx.clock.install({ time: NOW });
  if (o.fake !== false) await ctx.addInitScript(([conf, src]) => { window.__HABITS_FAKE_CONF__ = conf; (0, eval)(src); }, [Object.assign({ user: "tester", tz: o.tz || "America/Los_Angeles", seed: true, push: "connected" }, o.conf || {}), FAKE]);
  // this file covers the Habits app itself in its classic layout; the members-beta layout for testers (mockups 30-39)
  // is covered in tests/members.browser.js
  if (!o.member) await ctx.addInitScript(() => { window.__BM_HABITS_CLASSIC = true; });
  const reqs = [];
  ctx.on("request", (r) => reqs.push(r.url()));
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: o.env || ENV_ON }));
  if (o.perms) await ctx.grantPermissions(o.perms, { origin: BASE });
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + (o.path || "/habits/"), { waitUntil: "load" });
  await p.waitForFunction(() => !document.querySelector("#habits .hb-loading"), null, { timeout: 15000 }).catch(() => {});
  await sleep(250);
  return { ctx, p, errors, reqs };
}
const text = (p, s) => p.textContent(s).then((t) => (t || "").replace(/\s+/g, " ").trim()).catch(() => "");
// the count on Today: "1 / 5 done" (public and demo layout) or "1 of 5 done" (member testers, mockup 30)
const count = async (p) => (await text(p, (await p.$(".mb-hbcount")) ? ".mb-hbcount" : ".hb-count")).replace(/ of /, " / ");
async function waitIdle(p) { await p.waitForFunction(() => !document.querySelector(".hb-busy"), null, { timeout: 5000 }).catch(() => {}); await sleep(80); }
const rowOf = (p, name) => p.locator(".hb-row", { hasText: name }).first();

(async () => {
  const b = await chromium.launch();

  console.log("1. Access and privacy");
  { const { ctx, p } = await open(b, { env: 'window.BM_HABITS_ENV = {"enabled":false,"reason":"host"};' });
    ok(/Not available/.test(await text(p, "#habits")) && !(await p.$(".hb-row")), "env off (live site / unlisted host): Not available, nothing else");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { conf: { user: null, push: "install" } });   // in Safari, not the Home Screen app
    const t = await text(p, "#habits");
    ok(/Sign in to track your habits\. It\u2019s free\./.test(t) && !/approved test|Private test/i.test(t) && !(await p.$(".hb-row")) && !/Mobility: hips/.test(await p.content()), "signed out: sign-in screen, no habit data in the page");
    ok(await p.isVisible("text=Continue with Google") && await p.isVisible("#hb-otp-email"), "signed out: Google and email-code sign-in");
    await p.fill("#hb-otp-email", "tester@example.test"); await p.click("text=Email me a sign-in code"); await sleep(300);
    await p.fill("#hb-otp-code", "123456"); await p.click("button:has-text('Sign in')"); await sleep(900);
    ok(/Your habits|Up next/i.test(await text(p, "#habits")), "email code sign-in lands on Today");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { conf: { user: "ordinary" } });
    ok(/No access/.test(await text(p, "#habits")) && /someone@example.test/.test(await text(p, "#habits")) && !(await p.$(".hb-row")), "ordinary account: No access, nothing loaded");
    await ctx.close(); }
  { const { ctx, p, reqs } = await open(b, { fake: false, env: 'window.BM_HABITS_ENV = {"enabled":false,"reason":"config"};' });
    ok(/Not available/.test(await text(p, "#habits")), "real page, not configured: Not available");
    ok(!reqs.some((u) => /analytics\.js|posthog|\/ingest\//.test(u)), "no analytics on /habits/");
    ok(!reqs.some((u) => /ibuoklisbfeomrtjedui/.test(u)), "never contacts the production Supabase project");
    ok(await p.getAttribute('meta[name="robots"]', "content") === "noindex, nofollow", "noindex");
    await ctx.close(); }
  { const { ctx, p, reqs } = await open(b, { fake: false, path: "/calorie-calculator-tdee/" });
    await sleep(800);
    ok(reqs.some((u) => /analytics\.js/.test(u)) && await p.$(".site-header") && await p.$(".site-footer"), "calculator pages unchanged: analytics, header and footer still load");
    const links = await p.$$eval("a", (as) => as.filter((a) => (a.getAttribute("href") || "").startsWith("/habits")).length);
    ok(links === 0, "no link to /habits/ in the calculator navigation");
    await ctx.close(); }
  { const home = fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8"), sm = fs.readFileSync(path.join(__dirname, "..", "..", "sitemap.xml"), "utf8"), lay = fs.readFileSync(path.join(__dirname, "..", "..", "assets/js/layout.js"), "utf8");
    ok(!/\/habits/.test(home) && !/habits/.test(sm) && !/"\/habits\//.test(lay.split("CALCULATORS")[1] || ""), "not on the home page, in the sitemap or in the menu");
    const v = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "vercel.json"), "utf8"));
    ok(v.redirects.filter((r) => /^\/habits/.test(r.source) && r.has && /bodymath\.io/.test(r.has[0].value)).length >= 4, "vercel.json sends /habits on bodymath.io to the home page");
    ok(v.headers.some((h) => h.source === "/habits/(.*)" && h.headers.some((x) => /no-store/.test(x.value))), "/habits/ is never cached publicly"); }

  { // the demo page: real screens, made-up data, links stay inside the demo, no account needed
    const ctx = await b.newContext({ ...PHONE }); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(BASE + "/habits/demo/"); await sleep(1500);
    ok(/Your habits/.test(await text(p, "#habits")) && /made-up data/.test(await text(p, ".hb-demo")), "demo page: Today with made-up data, clearly labelled");
    await p.click(".hb-tabs a[data-nav=progress]:visible, .mb-hbseg a[data-nav=progress]:visible"); await sleep(300);
    ok(/\/habits\/demo\/\?view=progress$/.test(p.url()) && !errs.length, "demo page: navigation stays in the demo, no errors");
    await ctx.close(); }

  console.log("2. Today");
  { const { ctx, p, errors } = await open(b);
    ok(/1 \/ 5 done/.test(await count(p)), "1 of 5 daily done; the weekly goal isn't in that count");
    const wk = await p.evaluate(() => { const S = window.__habits.state(), L = window.HabitLogic, h = S.habits.find((x) => x.cadence === "weekly"); const w = L.weekStatus(h, S.revs, S.ix, S.pauses, L.weekStart(S.today), S.today); return w.sessions + " of " + w.target; });
    ok((await p.$(".mb-hbweek")) ? (await text(p, ".mb-hbweek")).includes(wk + " days logged") : (await text(p, ".hb-weekly-main")).includes(wk + " sessions"), "weekly goal shown separately: " + wk + " sessions");
    ok(/Reminders on/.test(await text(p, (await p.$(".mb-hbrem")) ? ".mb-hbrem" : ".hb-sum")), "Reminders on chip only once the device is connected");
    const cr = rowOf(p, "Take creatine");
    await cr.locator(".hb-check").click(); await waitIdle(p);
    ok(/2 \/ 5 done/.test(await count(p)) && await rowOf(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "true", "check button: done (2 of 5)");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("hb-check")), "focus stays on the check button after saving");
    await rowOf(p, "Take creatine").locator("text=Undo").click(); await waitIdle(p);
    ok(/1 \/ 5 done/.test(await count(p)), "Undo: back to 1 of 5");
    await rowOf(p, "Steps").locator(".hb-plus").click(); await waitIdle(p);
    ok(/7,000 \/ 8,000 steps/.test(await text(p, ".hb-row:has-text('Steps') .hb-amt")), "quick add +1,000: 7,000 / 8,000 steps");
    await rowOf(p, "Steps").locator("text=Edit amount").click();
    await p.fill(".hb-amtedit input", "9500"); await p.click(".hb-amtedit button[type=submit]"); await waitIdle(p);
    ok(/9,500 \/ 8,000 steps/.test(await text(p, ".hb-row:has-text('Steps')")) && /2 \/ 5 done/.test(await count(p)), "edit amount: 9,500 / 8,000 kept above target, counts as done");
    const bar = await rowOf(p, "Steps").locator(".hb-amt .hb-bar i").getAttribute("style");
    ok(/width:100%/.test(bar), "progress bar capped at 100%");
    ok(!(await p.$(".hb-row .hb-name[data-act=done]")), "the title opens details; completion has its own button");
    // future
    const tomorrow = await p.evaluate(() => { const S = window.__habits.state(); return window.HabitLogic.addDays(S.today, 1); });
    const wd = await p.evaluate(() => { const S = window.__habits.state(); return window.HabitLogic.isoDow(S.today); });
    if (wd < 7) {
      await p.click(`:is(.hb-day, .mb-hbnav button)[data-d="${tomorrow}"]`); await sleep(200);
      ok(/You can check these off on the day/.test(await text(p, "#habits")) && await p.$$eval(".hb-row .hb-check, .hb-row .hb-plus", (bs) => bs.every((x) => x.disabled)), "future day: plans shown, can't complete early");
    } else ok(true, "future day (skipped: today is Sunday)");
    const yday = await p.evaluate(() => { const S = window.__habits.state(); return window.HabitLogic.addDays(S.today, -1); });
    await p.goto(BASE + "/habits/?date=" + yday); await sleep(600);
    ok(/editing yesterday/.test(await text(p, "#habits")) && /Not done|Done/.test(await text(p, "#habits")), "past day: date-relative labels, corrections allowed");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    await ctx.close(); }

  console.log("3. Saving honestly");
  { const { ctx, p } = await open(b);
    await p.evaluate(() => { window.__HABITS_FAKE_FAIL__ = true; });
    await rowOf(p, "Take creatine").locator(".hb-check").click(); await waitIdle(p);
    ok(/offline\. Not saved/.test(await text(p, ".hb-row:has-text('Take creatine')")) && await rowOf(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "false", "offline: shown as not saved, not as done");
    await p.evaluate(() => { window.__HABITS_FAKE_FAIL__ = false; });
    await rowOf(p, "Take creatine").locator("text=Retry").click(); await waitIdle(p);
    ok(await rowOf(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "true", "Retry saves it");
    // the server applied the add but the response was lost: Retry must not count it twice
    await p.evaluate(() => { window.__HABITS_FAKE_LOSE_RESPONSE__ = true; });
    await rowOf(p, "Steps").locator(".hb-plus").click(); await waitIdle(p);
    ok(/Not saved/.test(await text(p, ".hb-row:has-text('Steps')")), "lost response: reported as not saved");
    await rowOf(p, "Steps").locator("text=Retry").click(); await waitIdle(p);
    ok(/7,000 \/ 8,000/.test(await text(p, ".hb-row:has-text('Steps')")), "Retry with the same request id: counted once (6,000 + 1,000 = 7,000)");
    await ctx.close(); }

  console.log("4. Creating and editing");
  { const { ctx, p } = await open(b, { conf: { push: "not_requested" } });
    await p.click(".hb-add:visible, .mb-addbtn:visible"); await sleep(300);
    ok(await p.$$eval(".hb-templates button", (x) => x.length) === 19 && (await p.$$eval(".hb-tplh", (x) => x.map((e) => e.textContent).join(","))) === "Move,Fuel,Focus", "19 built-in habits in Move, Fuel and Focus");
    ok(await p.inputValue("#hb-name") === "Steps" && await p.inputValue("#hb-target") === "8000" && await p.inputValue("#hb-unit") === "steps", "Steps first: 8,000 steps a day, adjustable");
    await p.click(".hb-templates button:has-text('Mobility')");
    ok(await p.$$eval(".hb-chips button", (x) => x.map((e) => e.textContent).join(",")) === "Hips,Upper back,Shoulders,Ankles,Full body", "Mobility: pick a focus");
    await p.click("[data-opt=mobility_ankles]");
    ok(await p.inputValue("#hb-name") === "Mobility: ankles" && await p.evaluate(() => window.__habits.state().form.template) === "mobility_ankles" && /Knee-to-wall/.test(await text(p, ".hb-focus")), "focus sets the name, the template and a tip");
    await p.click(".hb-templates button:has-text('Hit my protein goal')");
    ok(await p.inputValue("#hb-target") === "168" && /168 g a day/.test(await text(p, ".hb-goalnote")), "protein goal: target from the profile (168 g)");
    await p.click(".hb-templates button:has-text('Meet my calorie target')");
    ok(/2,233 cal a day/.test(await text(p, ".hb-goalnote")) && await p.getAttribute("[data-seg='How will you track it?'][data-v=binary]", "aria-pressed") === "true", "calorie target: a check-off habit showing the profile's 2,233 cal");
    await p.click(".hb-templates button:has-text('Meal prep')");
    ok(await p.getAttribute("[data-seg=Schedule][data-v=days]", "aria-pressed") === "true" && (await p.$$eval(".hb-days button[aria-pressed=true]", (x) => x.map((e) => e.getAttribute("aria-label")).join(","))) === "Sunday", "meal prep: Sundays only");
    ok(/Times per week/.test(await text(p, "[data-seg=Schedule][data-v=weekly]")), "schedule offers Times per week");
    await p.click(".hb-templates button:has-text('Take creatine')");
    ok(await p.inputValue("#hb-name") === "Take creatine" && !/\bmg\b|gram/i.test(await text(p, "#habits")), "template fills an editable name; no dose prescribed");
    ok(/Save & set up reminders/.test(await text(p, ".hb-formfoot")), "reminder on, device not connected: Save & set up reminders");
    await p.click(".hb-remind .hb-switch");
    ok(/Create habit/.test(await text(p, ".hb-formfoot")), "reminders off: Create habit");
    await p.click(".hb-remind .hb-switch");
    await p.fill("#hb-name", ""); await p.click(".hb-formfoot button"); await sleep(200);
    ok(/Give your habit a name/.test(await text(p, "#habits")) && await p.getAttribute("#hb-name", "aria-invalid") === "true", "validation: name required, field marked invalid");
    await p.fill("#hb-name", "Creatine (test)");
    await p.reload(); await sleep(900);
    ok(await p.inputValue("#hb-name") === "Creatine (test)", "draft survives a reload (and a trip through sign-in)");
    await p.click(".hb-formfoot button"); await sleep(900);
    ok(/One last step|Your reminder/.test(await text(p, "#habits")) && /view=setup/.test(p.url()), "saved first, then sent to reminder setup");
    await p.goto(BASE + "/habits/"); await sleep(700);
    ok(await p.isVisible(".hb-row:has-text('Creatine (test)')"), "new habit on Today");
    // custom amount habit with chosen days
    await p.goto(BASE + "/habits/?view=new"); await sleep(600);
    await p.click(".hb-templates button:has-text('Create your own')");
    await p.fill("#hb-name", "Read"); await p.click("[data-seg='How will you track it?'][data-v=amount]");
    await p.fill("#hb-target", "2.5"); await p.fill("#hb-unit", "pages"); await p.click(".hb-formfoot button"); await sleep(200);
    ok(/whole number/.test(await text(p, "#habits")), "amounts must be whole numbers");
    await p.fill("#hb-target", "20"); await p.click("[data-seg=Schedule][data-v=days]");
    ok(await p.$$eval(".hb-days button[aria-pressed=true]", (x) => x.length) === 5, "Choose days starts with weekdays");
    await p.click(".hb-remind .hb-switch"); await p.click(".hb-formfoot button"); await sleep(900);
    {
      // weekdays only: on Today on a weekday, not on Today on a Saturday or Sunday (the day is the page's, in Los Angeles)
      const c = await p.evaluate(() => { const S = window.__habits.state(), L = window.HabitLogic, h = S.habits.find((x) => x.name === "Read"), r = h && L.revisionAt(S.revs, h.id, S.today);
        return h && r && { kind: h.kind, unit: h.unit, target: r.target, days: r.days, today: S.today, scheduled: (r.days & L.dayBit(S.today)) !== 0 }; });
      const shown = await p.isVisible(".hb-row:has-text('Read')");
      ok(c && c.kind === "amount" && c.unit === "pages" && c.target === 20 && c.days === 31 && shown === c.scheduled,
        "custom amount habit created (20 pages, Monday to Friday), " + (c && c.scheduled ? "on Today" : "not on Today") + " on " + (c && c.today) + " " + JSON.stringify(c));
    }
    // edit: target from tomorrow
    const id = await p.evaluate(() => window.__habits.state().habits.find((h) => h.name === "Steps").id);
    await p.goto(BASE + "/habits/?view=edit&habit=" + id); await sleep(600);
    ok(/start tomorrow/.test(await text(p, "#habits")) && await p.$$eval("[data-seg='How will you track it?']", (x) => x.every((b) => b.disabled)), "edit: schedule changes start tomorrow; tracking type locked");
    await p.fill("#hb-target", "9000"); await p.click(".hb-formfoot button"); await sleep(900);
    const st = await p.evaluate((id) => { const S = window.__habits.state(), L = window.HabitLogic; return [L.revisionAt(S.revs, id, S.today).target, L.revisionAt(S.revs, id, L.addDays(S.today, 1)).target]; }, id);
    ok(st[0] === 8000 && st[1] === 9000, "edit: today keeps 8,000, tomorrow is 9,000");
    await p.goto(BASE + "/habits/?view=edit&habit=" + id); await sleep(600);
    await p.click("text=Archive habit"); await p.click("[data-act=archive-yes]"); await sleep(900);
    ok(/view=progress/.test(p.url()) && /archived/.test(await text(p, ".hb-quests")), "archive: history kept (still in Progress)");
    await ctx.close(); }

  console.log("4b. Goals from the profile");
  { const { ctx, p } = await open(b);
    const meta = await text(p, ".hb-row:has-text('Hit my protein goal') .hb-meta");
    ok(/168 g/.test(meta), "protein habit: 168 g, the profile's goal");
    // someone set the habit to 150 g; the profile says 168 g: the next load puts it back, from tomorrow
    const pid = await p.evaluate(() => window.__habits.state().habits.find((h) => h.template === "protein_goal").id);
    await p.evaluate((id) => { const h = window.__habits.state().habits.find((x) => x.id === id); return window.HabitData.update(id, { target: 150 }, h.version); }, pid);
    await p.reload(); await sleep(1200);
    const tg = await p.evaluate((id) => { const S = window.__habits.state(), L = window.HabitLogic; return L.revisionAt(S.revs, id, L.addDays(S.today, 1)).target; }, pid);
    ok(tg === 168, "protein target follows the profile again (from tomorrow): " + tg);
    await ctx.close(); }

  console.log("5. Weekly goals, detail, progress");
  { const { ctx, p } = await open(b, { device: DESK });
    const card = () => p.locator(".hb-aside .hb-card[aria-labelledby]", { hasText: "Train this week" });   // the weekly-goal card, not "Next reminder"
    const n0 = +/(\d+) of 3/.exec(await card().textContent())[1];
    if (/Log a session today/.test(await card().textContent())) {
      await card().locator("text=Log a session today").click(); await waitIdle(p);
      ok(new RegExp((n0 + 1) + " of 3").test(await card().textContent()) && /Logged today/.test(await card().textContent()), "log a session: " + (n0 + 1) + " of 3, one per day");
      await card().locator("text=Undo").click(); await waitIdle(p);
      ok(new RegExp(n0 + " of 3").test(await card().textContent()), "undo the session");
    } else { ok(true, "weekly session (already logged today in the fixtures)"); ok(true, "undo (n/a)"); }
    ok(/1 \/ 5 done/.test(await count(p)), "weekly session never changes the daily count");
    await p.click(".hb-aside button:has-text('Train this week')"); await sleep(500);
    ok(/Recent weeks/.test(await text(p, "#habits")) && /full Monday–Sunday weeks/.test(await text(p, "#habits")), "weekly detail: recent weeks and the rule explained");
    await p.click("text=Pause this week"); await waitIdle(p);
    ok(/Paused this week/.test(await text(p, ".hb-main")), "Pause this week");
    await p.goto(BASE + "/habits/?view=progress"); await sleep(600);
    const shown = await text(p, ".hb-rate");
    const calc = await p.evaluate(() => { const S = window.__habits.state(), L = window.HabitLogic, h = S.habits[0]; const r = L.dailyRate(h, S.revs, S.ix, L.addDays(S.today, -27), S.today, S.today); return r.done + " of " + r.eligible; });
    ok(shown.includes(calc + " planned check-ins"), "progress rate matches the rules (" + calc + ")");
    const lv = await p.evaluate(() => { const t = document.querySelector(".hb-lvnum"); return t && +t.textContent; });
    ok(lv >= 1 && /XP to level/.test(await text(p, ".hb-game")) && await p.isVisible("#hb-char canvas"), "character card: your character, level " + lv + ", XP to the next level");
    ok((await p.$$eval(".hb-stat .hb-ab", (x) => x.map((e) => e.textContent).join(","))).startsWith("Move,Fuel,Focus") && (await p.$$(".hb-quest")).length === (await p.evaluate(() => window.__habits.state().habits.length)), "stats (Move, Fuel, Focus) and one quest per habit");
    ok((await p.$$(".hb-badge")).length === 6 && /First step/.test(await text(p, ".hb-badge.on")), "badges: First step unlocked");
    const lvl = await p.evaluate(() => { const T = ["Day One", "Regular", "Locked In", "Gym Rat", "Sleeper Build", "Built Different", "Absolute Unit", "Final Form", "Final Boss", "Legend"];
      const n = +document.querySelector(".hb-lvnum").textContent, t = document.querySelector(".hb-ttl").textContent; return T[n - 1] === t ? n + " " + t : "mismatch " + n + " " + t; });
    ok(!/mismatch/.test(lvl), "level title from the 10-level table: " + lvl);
    ok(await p.$$eval(".hb-grid li", (x) => x.length) === 28 && /Skipped days don’t count toward your rate/.test(await text(p, "#habits")), "28-day grid and the denominator explained");
    ok(await p.$$eval(".hb-grid .hb-sr", (x) => x.every((s) => /: (done|missed|skipped|partly done|not scheduled|today, not finished yet|upcoming|before the habit started)/.test(s.textContent))), "each day says its status in words (not colour only)");
    const wid = await p.evaluate(() => window.__habits.state().habits.find((h) => h.cadence === "weekly").id);
    await p.click('[data-quest="' + wid + '"]'); await sleep(400);
    ok(/Weekly success/.test(await text(p, ".hb-rate")) && !/Completion rate/.test(await text(p, ".hb-rate")), "weekly goals get a separate weekly success rate");
    // notification deep link: habit + date opens its detail
    const cid = await p.evaluate(() => window.__habits.state().habits.find((h) => h.name === "Take creatine").id);
    await p.goto(BASE + "/habits/?habit=" + cid + "&date=" + (await p.evaluate(() => window.__habits.state().today))); await sleep(700);
    ok(/Take creatine/.test(await text(p, "h1")) && await rowOf(p, "Take creatine").locator(".hb-check").getAttribute("aria-pressed") === "false", "notification link opens the habit; doesn't complete it");
    await p.click("text=Skip today"); await waitIdle(p);
    ok(/Skipped today/.test(await text(p, ".hb-main")), "skip today from the detail page");
    await ctx.close(); }

  console.log("6. Reminders and setup");
  { const { ctx, p } = await open(b, { path: "/habits/?view=reminders" });
    ok(/This iPhone.*Connected/.test(await text(p, ".hb-device")), "connected device card");
    await p.click("text=Send test notification"); await sleep(400);
    ok(/Test sent — did it arrive\?/.test(await text(p, ".hb-testbox")) && !/delivered/i.test(await text(p, ".hb-testbox")), "after the push service accepts: 'Test sent — did it arrive?' (not 'delivered')");
    await p.click("text=I didn’t get it"); await sleep(150);
    ok(/Focus|Do Not Disturb/.test(await text(p, ".hb-testbox")), "troubleshooting when it didn't arrive");
    await p.click(".hb-testbox >> text=Send another test"); await sleep(400); await p.click("text=Yes, I received it"); await sleep(150);
    ok(/working/.test(await text(p, ".hb-testbox")), "Yes, I received it");
    await p.click("[data-act=pause-all]"); await sleep(400);
    ok(await p.getAttribute("[data-act=pause-all]", "aria-checked") === "false" && /paused/.test(await text(p, "#habits")), "pause all reminders (tracking unchanged)");
    await p.click("[data-act=names]"); await sleep(400);
    ok(await p.getAttribute("[data-act=names]", "aria-checked") === "true", "show habit names on the Lock Screen: opt-in");
    await p.click("text=Turn off on this device"); await sleep(300);
    ok(/Off on this/.test(await text(p, ".hb-device")), "turn off on this device");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/habits/?view=setup", conf: { push: "install" } });
    const t = await text(p, "#habits");
    ok(/iPhone setup · 1 of 2/.test(t) && await p.$$eval(".hb-steps li", (x) => x.length) === 4 && /Open as Web App/.test(t), "iPhone in Safari: install steps (4), 'Open as Web App' tip");
    ok(!(await p.$("[data-act=enable]")) && !/Install/.test(await p.$$eval("button", (bs) => bs.map((x) => x.textContent).join(" "))), "no fake Install button, no Enable before installing");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/habits/?view=setup", conf: { push: "not_requested" } });
    ok(/One last step/.test(await text(p, "#habits")) && /Then choose Allow in the iPhone prompt/.test(await text(p, "#habits")), "installed app: one explicit Enable reminders step");
    await p.click("[data-act=enable]"); await sleep(500);
    ok(/view=reminders/.test(p.url()) && /Connected/.test(await text(p, ".hb-device")), "Enable reminders: connected only after the server saved it");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/habits/?view=reminders", conf: { push: "denied" } });
    ok(/Notifications are off for Habits/.test(await text(p, ".hb-device")) && /Settings/.test(await text(p, ".hb-device")), "permission blocked: how to turn it on in Settings");
    await p.goto(BASE + "/habits/"); await sleep(600);
    ok(/Finish reminder setup/.test(await text(p, ".hb-sum")) && !/Reminders on/.test(await text(p, ".hb-sum")), "never 'Reminders on' before registration: 'Finish reminder setup'");
    await ctx.close(); }
  // the real push.js, deciding this browser's state
  { const { ctx, p } = await open(b, { device: DESK, path: "/habits/?view=reminders", conf: { push: null } });
    await sleep(800);
    ok(await p.evaluate(() => window.__habits.state().device.state) === "denied", "real push.js: blocked permission (headless default) -> 'Notifications are off'");
    await ctx.close(); }
  // full Chromium (the default headless shell has no notification support)
  const full = await chromium.launch({ channel: "chromium" });
  { const { ctx, p } = await open(full, { device: DESK, path: "/habits/?view=reminders", conf: { push: null } });
    await sleep(800);
    ok(await p.evaluate(() => window.__habits.state().device.state) === "not_requested", "real push.js, desktop Chrome: permission not requested yet");
    const reg = await p.evaluate(() => navigator.serviceWorker.getRegistration("/habits/").then((r) => r && r.scope));
    ok(/\/habits\/$/.test(reg || ""), "service worker registered with scope /habits/ only");
    await ctx.close(); }
  { const { ctx, p } = await open(full, { device: DESK, path: "/habits/?view=reminders", conf: { push: null }, perms: ["notifications"] });
    await sleep(800);
    ok(await p.evaluate(() => window.__habits.state().device.state) === "no_subscription" && /Reconnect/.test(await text(p, ".hb-main")), "real push.js: permission granted but no subscription -> Reconnect");
    await ctx.close(); }
  await full.close();
  const IOS17 = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
  { const { ctx, p } = await open(b, { path: "/habits/?view=reminders", conf: { push: null }, ctx: { userAgent: IOS17 } });
    await sleep(500);
    ok(await p.evaluate(() => window.__habits.state().device.state) === "install", "real push.js, iPhone iOS 17 in Safari: Home Screen installation required");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/habits/?view=reminders", conf: { push: null } });   // Playwright's iPhone 13 is iOS 15
    await sleep(500);
    ok(await p.evaluate(() => window.__habits.state().device.state) === "unsupported" && /iOS 16.4/.test(await text(p, ".hb-device")), "real push.js, iOS 15: unsupported, says iOS 16.4+ is needed");
    await ctx.close(); }
  { const r = await fetch(BASE + "/habits/manifest.webmanifest"); const m = await r.json();
    ok(m.name === "Bodymath Habits" && m.short_name === "Habits" && m.scope === "/" && m.display === "standalone" && m.id === "/habits/", "manifest: Bodymath Habits / Habits, scope '/' (D45-A) and its own id");
    const root = fs.readdirSync(path.join(__dirname, "..", "..")).filter((f) => /^(sw\.js|manifest\.(json|webmanifest))$/.test(f));
    ok(!root.length, "no root service worker or manifest added"); }

  console.log("XP (demo backend, same rules as the database)");
  { const { ctx, p, errors } = await open(b);
    const st = () => p.evaluate(() => window.__habits.state().xp);
    const toasts = [];
    await p.exposeFunction("__toast", (t) => toasts.push(t));
    await p.evaluate(() => new MutationObserver(() => { const t = document.querySelector(".hb-toast"); if (t && !t.hidden) window.__toast(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }));
    let x = await st();
    const info = (t) => p.evaluate((t) => window.HabitLogic.levelInfo(t), t);
    let li = await info(x.total);
    ok(x && x.total > 0 && /Daily XP/.test(await text(p, ".hb-dxp")) && (await text(p, ".hb-dxp")).includes(x.today.xp + " / 105"), "Today: daily XP shown apart from the level (" + x.today.xp + " / 105)");
    ok((await text(p, ".hb-daypanel .hb-lv")).includes("Level " + li.lvl + " · " + li.title) && (await text(p, ".hb-daypanel .hb-xptext")).includes(li.into.toLocaleString("en-US") + " / " + li.span.toLocaleString("en-US") + " XP"), "Today: level and progress from the server total (" + x.total + " XP = level " + li.lvl + ", " + li.into + " / " + li.span + ")");
    // complete a habit: +35, exactly once
    const before = x.total, r0 = x.today.rewards;
    await rowOf(p, "Take creatine").locator(".hb-check").click(); await waitIdle(p); await sleep(300);
    x = await st();
    ok(x.total === before + 35 && x.today.rewards === r0 + 1 && toasts.some((t) => /^\+35 XP$/.test(t.trim())), "a completed habit: +35 XP, shown once");
    // undo: the 35 goes back, no reward message
    const clearToast = () => p.evaluate(() => { const t = document.querySelector(".hb-toast"); if (t) t.hidden = true; });
    await clearToast(); toasts.length = 0;
    await rowOf(p, "Take creatine").locator("text=Undo").click(); await waitIdle(p); await sleep(300);
    x = await st();
    ok(x.total === before && !toasts.some((t) => /XP|Level up/.test(t)), "undo: XP back to " + before + ", no reward or level-up message");
    // fill the day to the cap through the backend, then a check-in in the page earns nothing and says so
    await p.evaluate(async () => {
      const S = window.__habits.state(), B = window.__HABITS_BACKEND__, L = window.HabitLogic;
      for (const h of S.habits.filter((h) => h.cadence === "daily" && h.name !== "Take creatine")) {
        const r = L.revisionAt(S.revs, h.id, S.today);
        if (h.kind === "amount") await B.setAmount(h.id, S.today, r.target, null); else await B.setDone(h.id, S.today, true, null);
      }
    });
    await p.reload(); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(400);
    x = await st(); const capped = x.total;
    ok(x.today.rewards === 3 && x.today.xp === 105 && (await text(p, ".hb-dxp")).includes("105 / 105"), "cap: 3 rewards, Daily XP 105 / 105");
    toasts.length = 0;
    await p.evaluate(() => new MutationObserver(() => { const t = document.querySelector(".hb-toast"); if (t && !t.hidden) window.__toast(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }));
    await rowOf(p, "Take creatine").locator(".hb-check").click(); await waitIdle(p); await sleep(300);
    x = await st();
    ok(x.total === capped && !toasts.some((t) => /\+\d+ XP/.test(t)) && toasts.some((t) => /maxed/.test(t)), "after the cap: no +XP, the page says today's XP is maxed");
    // reload: same total, no level-up replay
    toasts.length = 0;
    await p.reload(); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(400);
    await p.evaluate(() => new MutationObserver(() => { const t = document.querySelector(".hb-toast"); if (t && !t.hidden) window.__toast(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }));
    await sleep(4500);
    ok((await st()).total === capped && !toasts.some((t) => /Level up/.test(t)) && !(await p.$(".hb-celebrate")), "reload: total kept, no level-up replayed");
    // displays agree: Today vs Progress
    const todayLv = await text(p, ".hb-daypanel .hb-lv");
    await p.goto(BASE + "/habits/?view=progress"); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(600);
    li = await info(capped);
    ok(todayLv.includes("Level " + li.lvl) && (await text(p, ".hb-lvnum")) === String(li.lvl) && (await text(p, ".hb-ttl")) === li.title &&
       new RegExp(capped.toLocaleString("en-US") + " ?Total XP").test(await text(p, ".hb-counters")), "Progress and Today agree: level " + li.lvl + " " + li.title + ", " + capped + " total XP");
    ok(/35 XP, for up to 3 different habits a day/.test(await text(p, "#habits")), "Progress explains the XP rules");
    // the weekly goal: reach this week's target -> one +45, itemized
    await p.goto(BASE + "/habits/"); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(400);
    const wk = await p.evaluate(async () => {
      const S = window.__habits.state(), L = window.HabitLogic, B = window.__HABITS_BACKEND__, h = S.habits.find((x) => x.cadence === "weekly");
      const w = L.weekStatus(h, S.revs, S.ix, S.pauses, L.weekStart(S.today), S.today), ws = L.weekStart(S.today);
      let need = w.target - w.sessions;
      for (let d = ws; d < S.today && need > 1; d = L.addDays(d, 1)) { const e = L.entryOf(S.ix, h.id, d); if (!(e && e.value)) { await B.setDone(h.id, d, true, null); need--; } }
      return { need, id: h.id, tag: !!document.querySelector(".hb-xptag") };
    });
    {
      // before the week's target: 'Weekly XP goal · +45 XP'; once the seed's sessions already meet it (later in the week): 'Weekly bonus earned · +45 XP'
      const w0 = (await st()).week, main = await text(p, ".hb-weekly-main");
      ok(wk.tag && w0.goal === wk.id && (w0.earned ? /Weekly bonus earned · \+45 XP/ : /Weekly XP goal · \+45 XP/).test(main),
        "the weekly goal is marked as this week's XP goal (+45, " + (w0.earned ? "already earned" : "not yet earned") + ", " + w0.sessions + " of " + w0.target + ")");
    }
    if (wk.need === 1) {
      await p.reload(); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(400);
      await p.evaluate(() => new MutationObserver(() => { const t = document.querySelector(".hb-toast"); if (t && !t.hidden) window.__toast(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }));
      toasts.length = 0; const t0 = (await st()).total;
      await p.locator('.hb-weekly-main [data-act="session"][data-on="1"]').click(); await waitIdle(p); await sleep(300);
      x = await st();
      ok(x.week.earned && x.total === t0 + 45 && toasts.some((t) => /Weekly goal complete! \+45 XP/.test(t)) && /Weekly bonus earned/.test(await text(p, ".hb-weekly-main")), "weekly goal met: Weekly goal complete! +45 XP (today was capped, so no +35)");
      await clearToast(); toasts.length = 0;
      await p.locator('.hb-weekly-main [data-act="session"][data-on="0"]').click(); await waitIdle(p); await sleep(300);
      x = await st();
      ok(!x.week.earned && x.total === t0 && !toasts.some((t) => /XP/.test(t)), "weekly undo below target: the 45 goes back quietly");
    } else ok(true, "weekly bonus in the page: not reachable today (" + wk.need + " sessions still needed), covered by the logic and database tests");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("XP: more ways to earn (demo)");
  { const { ctx, p, errors } = await open(b, { path: "/habits/?view=progress" });
    await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(500);
    const st = () => p.evaluate(() => window.__habits.state().xp);
    const toastText = async () => { await sleep(250); return (await text(p, ".hb-toast")); };
    const clear = () => p.evaluate(() => { const t = document.querySelector(".hb-toast"); if (t) t.hidden = true; });
    ok((await p.$$(".hb-rw")).length === 4 && /More ways to earn XP/.test(await text(p, ".hb-rewards")) && /\+10 ?Log your weight/.test(await text(p, ".hb-rewards")), "Progress lists the 4 other rewards with their XP");
    let x0 = await st();
    await p.click('[data-act="demoreward"][data-k="weight"]'); await waitIdle(p);
    let x = await st(); let t = await toastText();
    ok(x.total === x0.total + 35 && x.rewards.weight.earned && x.rewards.weight.xp === 0 && /\+35 XP · Weight logged/.test(t), "weight with the linked habit: Log my weight checked off, +35 (not +45) [" + t + "]");
    ok(!(await p.$('[data-act="demoreward"][data-k="weight"]')) && /Earned today/.test(await text(p, ".hb-rewards")), "weight: shown as earned today, no second try");
    await clear(); x0 = x;
    await p.click('[data-act="demoreward"][data-k="measure"]'); await waitIdle(p);
    x = await st(); t = await toastText();
    ok(x.total === x0.total + 20 && /\+20 XP · Measurement recorded/.test(t), "measurement: +20 [" + t + "]");
    await clear(); x0 = x;
    await p.click('[data-act="demoreward"][data-k="profile"]'); await waitIdle(p);
    await clear();
    await p.click('[data-act="demoreward"][data-k="first_result"]'); await waitIdle(p);
    x = await st();
    ok(x.total === x0.total + 40 && x.rewards.profile.earned && x.rewards.first_result.earned, "profile and first saved result: +20 each");
    const again = await p.evaluate(async () => { const B = window.__HABITS_BACKEND__; for (const k of ["weight", "measure", "profile", "first_result"]) await B.demoReward(k); return (await B.xp()).total; });
    ok(again === x.total, "repeats earn nothing more (" + again + ")");
    await p.reload(); await p.waitForFunction(() => window.__habits && window.__habits.state().xp); await sleep(500);
    ok((await st()).total === x.total && (await p.$$(".hb-rw.on")).length === 4, "reload: the same total, all four shown earned");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("7. Layout and accessibility");
  for (const [name, dev] of [["360", { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }], ["390", PHONE], ["640 (1280 at 200% zoom)", { viewport: { width: 640, height: 450 } }], ["1280", DESK]]) {
    const { ctx, p, errors } = await open(b, { device: dev });
    const bad = [];
    for (const v of ["", "?view=progress", "?view=reminders", "?view=new", "?view=setup"]) {
      await p.goto(BASE + "/habits/" + v); await sleep(500);
      const r = await p.evaluate(() => {
        const over = document.documentElement.scrollWidth > innerWidth + 1;
        const small = [...document.querySelectorAll("#habits button, #habits a, #habits input, #habits select")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== "hidden" && e.offsetParent && b.height < 43.5; }).map((e) => (e.className || e.tagName) + ":" + Math.round(e.getBoundingClientRect().height));
        const tiny = [...document.querySelectorAll("#habits *")].filter((e) => e.offsetParent && e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.className);
        return { over, small, tiny };
      });
      if (r.over) bad.push(v + " overflows");
      if (r.small.length) bad.push(v + " small targets " + r.small.slice(0, 4).join(","));
      if (r.tiny.length) bad.push(v + " tiny text " + r.tiny.slice(0, 3).join(","));
    }
    ok(!bad.length, `${name}px: no sideways scroll, targets ≥44px, no tiny text` + (bad.length ? " (" + bad.join("; ") + ")" : ""));
    ok(!errors.length, `${name}px: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
    await ctx.close();
  }
  { const { ctx, p } = await open(b, { device: DESK });
    // keyboard: reach the first check button and press Space
    await p.focus(".hb-row:has-text('Take creatine') .hb-check");
    await p.keyboard.press("Space"); await waitIdle(p);
    ok(/2 \/ 5 done/.test(await count(p)) && await p.evaluate(() => document.activeElement.classList.contains("hb-check")), "keyboard: Space checks it off, focus stays");
    const labels = await p.$$eval(".hb-check, .hb-plus", (bs) => bs.every((x) => (x.getAttribute("aria-label") || "").length > 5));
    ok(labels, "completion controls have descriptive labels");
    const focusStyle = await p.evaluate(() => { const el = document.querySelector(".hb-plus"); el.focus(); return getComputedStyle(el).outlineStyle; });
    ok(focusStyle !== "none", "visible focus");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { ctx: { reducedMotion: "reduce" } });
    ok(await p.evaluate(() => getComputedStyle(document.querySelector(".hb-switch") || document.body, "::after").transitionDuration.split(",").every((d) => parseFloat(d) === 0)), "reduced motion: no transitions");
    await ctx.close(); }
  { // contrast of the main text pairs (WCAG AA 4.5:1)
    const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const cr = (a, b2) => { const x = lum(a), y = lum(b2); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const pairs = [["#292735", "#F8F7F3"], ["#615E70", "#F8F7F3"], ["#615E70", "#EEF0F7"], ["#F8F7F3", "#64577F"], ["#365744", "#DDE9DC"], ["#64577F", "#E6E1F0"], ["#A3382F", "#FBE3DF"], ["#615E70", "#F1EFF5"]];
    const low = pairs.filter((x) => cr(x[0], x[1]) < 4.5).map((x) => x.join(" on ") + " " + cr(x[0], x[1]).toFixed(2));
    ok(!low.length, "text colour pairs meet 4.5:1" + (low.length ? " (" + low.join("; ") + ")" : "")); }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
