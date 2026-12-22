// Browser test: "Where Do You Rank?" (/where-do-you-rank/) from the home page to a saved, shared result.
//   npm ci, python3 -m http.server 8765 (in the repo), then node tests/where-do-you-rank.browser.js
// Supabase is answered by a fake that keeps its rows in memory, so nothing real is ever contacted.
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://localhost:8765", URL_ = BASE + "/where-do-you-rank/";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(a === b, m + (a === b ? "" : ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b)));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000), UID = "11111111-2222-3333-4444-555555555555";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "member@example.com", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const SESSION = { access_token: b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig",
  refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user: USER };

let browser;
async function open(opt) {
  opt = opt || {};
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", acceptDownloads: true, ...opt.context });
  const page = await ctx.newPage(), t = { ctx, page, db: opt.db || [], errors: [], failSaves: false };
  page.on("pageerror", (e) => t.errors.push(e.message));
  if (opt.signedIn) await ctx.addInitScript((s) => localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s)), SESSION);
  if (opt.init) await ctx.addInitScript(opt.init);
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route(/^https:\/\/[^/]*supabase\.co\//, (r) => {
    const q = r.request(), u = new URL(q.url()), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const j = (s, o) => r.fulfill({ status: s, headers: cors, contentType: "application/json", body: o == null ? "" : JSON.stringify(o) });
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    if (u.pathname === "/auth/v1/authorize") { const to = new URL(u.searchParams.get("redirect_to")); to.searchParams.set("code", "fake"); return r.fulfill({ status: 302, headers: { location: to.href } }); }
    if (u.pathname === "/auth/v1/token") return j(200, SESSION);
    if (u.pathname === "/auth/v1/user") return j(200, USER);
    if (u.pathname === "/rest/v1/saved_results" && q.method() === "POST") { if (t.failSaves) return j(500, { message: "no" }); q.postDataJSON().forEach((x) => { if (!t.db.some((y) => y.client_id === x.client_id)) t.db.push({ id: "row" + t.db.length, ...x }); });   // like the table: one row per client_id
      return j(201, null); }
    if (u.pathname === "/rest/v1/saved_results") return j(200, t.db);
    if (u.pathname === "/rest/v1/weight_log") return j(200, opt.weights || []);
    return j(200, []);
  });
  t.done = async (name) => { eq(t.errors.join("; "), "", name + ": no script errors"); await ctx.close(); };
  t.text = (s) => page.locator(s).evaluate((e) => e.textContent);
  t.view = () => page.evaluate(() => document.body.dataset.view);
  t.results = () => page.waitForFunction(() => document.body.dataset.view === "results", null, { timeout: 5000 });
  t.error = () => page.evaluate(() => { const e = document.querySelector("#rk-entry .form-error"); return e && !e.hidden ? e.textContent.trim() : ""; });
  t.start = async (id) => {
    if (page.url() !== URL_) await page.goto(URL_);
    await page.click("#rk-tab-" + await page.evaluate((x) => RankTests.BY_ID[x].cat, id));
    await page.click(`[data-test=${id}]`); await page.click("#rk-go");
    await page.waitForFunction(() => !document.getElementById("rk-how").hidden);
  };
  t.bench = async (v) => { await t.start("bench_press"); await page.fill("#value", String(v || 315)); await page.click("#sex [data-value=m]"); await page.click("#rk-submit"); await t.results(); };
  return t;
}
const pick = (g, v) => `#rk-entry .seg[data-name=${g}] [data-value="${v}"]`;

const CASES = {
  async "home to result and back"() {
    const t = await open(), p = t.page;
    await p.goto(BASE + "/"); const tile = p.locator('a.tile[href="/where-do-you-rank/"]');
    eq((await tile.innerText()).replace(/\s+/g, " ").trim(), "Where Do You Rank?", "home tile");
    await tile.click(); await p.waitForURL(URL_);
    eq(await t.view(), "picker", "opens on the picker");
    eq(await p.locator("#rk-tests [aria-pressed=true]").innerText().then((x) => x.toLowerCase()), "bench press", "Bench is preselected");
    eq(await p.locator("#rk-tests button").count(), 8, "8 strength tests");
    await t.bench(315);
    eq(await t.text("#rk-rank"), "65th", "315 is 65th"); eq(await t.text("#rk-sub"), "Male powerlifters \u00b7 18+ \u00b7 U.S. meets", "group");
    ok(p.url() === URL_ && !/\d/.test(await p.title()), "nothing personal in the address or title");
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    await p.click(".site-header a.alltools"); await p.waitForURL(BASE + "/");
    await t.done("home");
  },
  async "back restores the category and test; shared details stay"() {
    const t = await open(), p = t.page;
    await t.start("run_5k"); await p.fill("#t-m", "26"); await p.click("#sex [data-value=f]"); await p.click(pick("compare", "age")); await p.fill("#age", "34"); await p.click("#rk-submit"); await t.results();
    ok(/34|3\d/.test(await t.text("#rk-sub")), "age band in the group line");
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "still on Cardio"); eq(await p.getAttribute("[data-test=run_5k]", "aria-pressed"), "true", "5K still picked");
    await p.click("[data-test=run_10k]"); await p.click("#rk-go");
    eq(await p.getAttribute("#sex [data-value=f]", "aria-pressed"), "true", "sex carried over"); eq(await p.inputValue("#age"), "34", "age carried over");
    await p.goBack(); eq(await t.view(), "picker", "browser Back works");
    await p.click("[data-test=run_5k]"); await p.click("#rk-go"); eq(await p.inputValue("#t-m"), "26", "each test keeps its own result");
    await t.done("back");
  },
  async "editing the score, and the What If stays separate"() {
    const t = await open(), p = t.page; await t.bench(315);
    const you = () => p.locator("#rk-chart").innerHTML(), what = await p.inputValue("#rk-what");
    eq(what, "365", "first What If");
    await p.click(".rk-b[data-dir='1']"); eq(await p.inputValue("#rk-score"), "320", "+ adds 5"); eq(await p.inputValue("#rk-what"), what, "+ leaves the What If alone");
    await p.click(".rk-b[data-dir='-1']"); eq(await p.inputValue("#rk-score"), "315", "- takes it back");
    const rank = await t.text("#rk-rank");
    await p.fill("#rk-what", "405"); await p.keyboard.press("Enter");
    eq(await p.inputValue("#rk-score"), "315", "What If leaves the score alone"); eq(await t.text("#rk-rank"), rank, "and the rank");
    ok(+await p.inputValue("#rk-range") > 0.5, "slider follows the field");
    const box = await p.locator("#rk-range").boundingBox(); await p.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    ok(+await p.inputValue("#rk-what") < 250, "field follows the slider: " + await p.inputValue("#rk-what")); ok(/drop to/.test(await t.text("#rk-then")), "a lower What If says drop");
    await p.fill("#rk-what", "315"); await p.keyboard.press("Enter"); ok(/stay at/.test(await t.text("#rk-then")), "same score says stay"); ok(!/NaN|undefined/.test(await you()), "coincident markers draw");
    await p.focus("#rk-range"); await p.keyboard.press("ArrowRight"); eq(await p.inputValue("#rk-what"), "320", "arrow key moves one step"); await p.keyboard.press("End"); await p.keyboard.press("Home");
    for (const v of ["", "abc", "99999", "-5"]) { await p.fill("#rk-score", v); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "bad score " + JSON.stringify(v) + " is put back"); }
    await p.fill("#rk-score", "405"); await p.keyboard.press("Enter"); await p.click("#rk-change"); eq(await t.view(), "entry", "change my details"); eq(await p.inputValue("#value"), "405", "the edited score is in the form");
    await t.done("editing");
  },
  async "entry: lifts, sets, units and mistakes"() {
    const t = await open(), p = t.page; await t.start("bench_press");
    await p.click("#rk-submit"); ok(/Enter your/.test(await t.error()), "empty: " + await t.error()); eq(await t.view(), "entry", "stays on the form");
    await p.fill("#value", "315"); await p.click("#rk-submit"); ok(/male or female/i.test(await t.error()), "sex needed");
    await p.click("#sex [data-value=m]"); await p.fill("#value", "0"); await p.click("#rk-submit"); ok(/from \d/.test(await t.error()), "zero lb: " + await t.error());
    await p.fill("#value", "9999"); await p.click("#rk-submit"); ok(/from \d/.test(await t.error()), "9999 lb");
    await p.fill("#value", "315"); await p.click(pick("units", "metric")); eq(await p.inputValue("#value"), "142.9", "lb to kg"); await p.click(pick("units", "imperial")); eq(await p.inputValue("#value"), "315", "and back unchanged");
    await p.click(pick("mode", "set")); await p.fill("#value", "225"); await p.click("#rk-submit"); ok(/reps/.test(await t.error()), "reps needed"); eq(await p.locator(".rk-reps button").count(), 12, "1 to 12 reps");
    await p.click(pick("reps", "5")); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "253.1", "225 x 5"); ok(/est\. max/.test(await t.text("#rk-unit")), "marked as estimated");
    await p.click("#rk-change"); await p.click(pick("mode", "max")); await p.fill("#value", "315"); await p.click(pick("compare", "class")); await p.click("#rk-submit"); ok(/body weight/.test(await t.error()), "class needs body weight");
    await p.fill("#bodyweight", "203"); await p.click("#rk-submit"); await t.results(); ok(/93 kg class/.test(await t.text("#rk-sub")), "weight class");
    await p.click("#rk-change"); await p.click(pick("compare", "age")); await p.fill("#age", "16"); await p.click("#rk-submit"); ok(/18 and over/.test(await t.error()), "adults only");
    await t.done("entry");
  },
  async "entry: reps, times, height, pulse, FFMI"() {
    const t = await open(), p = t.page;
    await t.start("push_ups"); await p.fill("#value", "0"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "0", "zero reps rank");
    await p.click(".rk-b[data-dir='-1']"); eq(await p.inputValue("#rk-score"), "0", "never below zero"); await p.fill("#rk-score", "12.5"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "0", "no half reps");
    await p.click("#rk-change"); await p.fill("#value", "12.5"); await p.click("#rk-submit"); ok(/whole reps/.test(await t.error()), "half reps refused"); await p.click(".rk-back");
    await t.start("pull_ups"); await p.fill("#value", "5"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); ok(/isn\u2019t a trustworthy/.test(await t.error()), "women's pull-ups are held back"); await p.click(".rk-back");
    await t.start("marathon"); await p.fill("#t-m", "4:05:00"); eq([await p.inputValue("#t-h"), await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), "4,5,00", "a pasted time fills the boxes"); await p.fill("#t-s", "75"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/Seconds/.test(await t.error()), "75 seconds refused");
    await p.fill("#t-s", "00"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "4:05:00", "marathon"); ok(/^FASTER/.test(await t.text("#rk-cap")), "faster than"); await p.fill("#rk-what", "3:30:00"); await p.keyboard.press("Enter"); ok(/reach/.test(await t.text("#rk-then")), "a faster What If reaches higher"); await p.click(".rk-back");
    await t.start("height"); await p.fill("#height-ft", "5"); await p.fill("#height-in", "10"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "5'10\"", "height"); ok(/sit at/.test(await t.text("#rk-then")), "height has no better or worse"); await p.click(".rk-back");
    await t.start("ffmi"); await p.click(pick("variant", "work")); await p.fill("#value", "150"); eq(await p.inputValue("#height-ft"), "5", "height carried over"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "21.5", "FFMI worked out"); await p.click(".rk-back");
    await t.start("vo2_max"); await p.fill("#value", "45"); await p.click("#sex [data-value=m]"); await p.fill("#age", ""); await p.click("#rk-submit"); ok(/age/i.test(await t.error()), "VO2 needs an age"); await p.fill("#age", "35"); await p.click("#rk-submit"); await t.results();
    await t.done("other entries");
  },
  async "all 19 tests, phones 320 and 390 wide and desktop"() {
    const V = { bench_press: 225, squat: 315, deadlift: 405, overhead_press: 135, push_ups: 30, pull_ups: 8, plank: 120, grip_strength: 110, vo2_max: 45, resting_heart_rate: 62, one_mile: 450, run_5k: 1560, run_10k: 3300, marathon: 14700, height: 70, ffmi: 20.5, arm_circumference: 14, waist_circumference: 36, lean_body_mass: 140 };
    await Promise.all([[320, 640], [390, 844], [1280, 900]].map(async ([width, height]) => {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page;
      for (const id of Object.keys(V)) {
        await t.start(id); const v = V[id];
        if (await p.isVisible("#t-m")) { await p.fill("#t-m", String(Math.floor(v / 60))); await p.fill("#t-s", "00"); if (await p.isVisible("#t-h")) { await p.fill("#t-h", String(Math.floor(v / 3600))); await p.fill("#t-m", String(Math.floor(v % 3600 / 60))); } }
        else if (id === "height") { await p.fill("#height-ft", "5"); await p.fill("#height-in", "10"); } else await p.fill("#value", String(v));
        await p.click("#sex [data-value=m]"); if (await p.isVisible("#age")) await p.fill("#age", "35");
        await p.click("#rk-submit"); await t.results();
        // The card and chart: nothing sideways, nothing cut off, no labels on top of each other.
        const bad = await p.evaluate(() => {
          const out = [], card = document.querySelector(".rk-card").getBoundingClientRect(), r = (e) => e.getBoundingClientRect();
          if (document.documentElement.scrollWidth > innerWidth) out.push("sideways scroll");
          document.querySelectorAll(".rk-top *, #rk-chart text").forEach((e) => { const b = r(e); if (b.width && (b.left < card.left || b.right > card.right + 0.5)) out.push("outside the card: " + (e.id || e.textContent)); });
          const plus = r(document.querySelectorAll(".rk-b")[1]), rank = r(document.getElementById("rk-rank")); if (rank.left < plus.right) out.push("rank over the + button");
          const f = document.getElementById("rk-score"); if (f.scrollWidth > f.clientWidth + 1) out.push("score cut off");
          const labels = [...document.querySelectorAll("#rk-chart text")].map((e) => [e.textContent, r(e)]);
          labels.forEach((a, i) => labels.slice(i + 1).forEach((b) => { if (a[1].left < b[1].right - 1 && b[1].left < a[1].right - 1 && a[1].top < b[1].bottom - 3 && b[1].top < a[1].bottom - 3) out.push("labels overlap: " + a[0] + " / " + b[0]); }));
          return out.join("; ");
        });
        eq(bad, "", id + " at " + width); ok(/^\d+(\.9)?(st|nd|rd|th)$/.test(await t.text("#rk-rank")), id + " has a rank");
        await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
      }
      await t.done("19 tests at " + width);
    }));
  },
  async "Data & method"() {
    const t = await open(), p = t.page; await t.bench(); await p.click("#rk-method");
    ok(await p.isVisible("#rk-sheet[open]"), "opens"); const s = await t.text("#rk-sheet");
    ["Who you\u2019re compared with", "How the test was done", "How your rank is worked out", "OpenPowerlifting", "Brzycki", "not medical advice"].forEach((w) => ok(s.includes(w), "says " + w));
    await p.keyboard.press("Escape"); ok(!await p.isVisible("#rk-sheet"), "Escape closes it"); eq(await p.evaluate(() => document.activeElement.id), "rk-method", "focus returns");
    await t.done("method");
  },
  async "share: the phone's share sheet, or a download"() {
    const init = () => { navigator.canShare = () => true; navigator.share = (d) => { window.shared = { n: d.files.length, type: d.files[0].type, size: d.files[0].size, text: d.text }; return Promise.resolve(); }; };
    const t = await open({ init }), p = t.page; await t.bench(); await p.fill("#rk-what", "500"); await p.keyboard.press("Enter"); await p.click("#rk-share"); await p.waitForFunction(() => window.shared);
    const s = await p.evaluate(() => window.shared); ok(s.n === 1 && s.type === "image/png" && s.size > 20000, "one picture"); ok(/Bench Press: 315 lb, 65th percentile/.test(s.text) && !/500/.test(s.text), "the real result, not the What If: " + s.text); await t.done("share sheet");
    const u = await open({ init: () => { navigator.canShare = undefined; navigator.share = undefined; } }), q = u.page; await u.bench(); await q.click("#rk-share"); await q.waitForSelector(".rk-dl");
    const [d] = await Promise.all([q.waitForEvent("download"), q.click(".rk-dl")]); eq(d.suggestedFilename(), "bodymath-bench-press.png", "file name");
    const f = fs.readFileSync(await d.path()); eq(f.readUInt32BE(16) + "x" + f.readUInt32BE(20), "1080x1350", "picture size"); await u.done("download");
  },
  async "save, signed in; a changed score is a new result"() {
    const t = await open({ signedIn: true }), p = t.page; await t.bench(); await p.waitForFunction(() => window.BMAuth && BMAuth.user());
    await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 1, "one row"); eq(await t.text("#rk-save"), "Saved", "button says Saved");
    const r = t.db[0]; eq(r.calculator, "rank", "saved as rank"); eq(r.inputs.score + r.inputs.score_unit + r.inputs.test, "315lbbench_press", "inputs"); eq(r.results.r_percentile + r.results.r_score, "65th315 lb", "results"); ok(!("age" in r.inputs) && !("body_weight" in r.inputs), "unused details are not saved");
    await p.fill("#rk-what", "405"); await p.keyboard.press("Enter"); eq(await t.text("#rk-save"), "Saved", "What If doesn't unsave it");
    await p.click(".rk-b[data-dir='1']"); await p.waitForFunction(() => document.getElementById("rk-save").textContent === "Save"); await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 2, "a second row"); eq(t.db[1].inputs.score, 320, "with the new score"); ok(t.db[0].client_id !== t.db[1].client_id, "its own id");
    await p.goto(BASE + "/profile/"); await p.waitForSelector(".pf-extra"); ok(/Where you rank/.test(await t.text("[data-hist='x:rank']")) && /Bench Press: \d\d(th|st|nd|rd) percentile/.test(await t.text("[data-hist='x:rank']")), "shown on the profile");
    await p.click("[data-hist='x:rank']"); await p.waitForTimeout(300); ok(/Male powerlifters/.test(await p.innerText("body")), "and in its history"); await t.done("save");
  },
  async "save: a failed upload is kept and can be retried"() {
    const t = await open({ signedIn: true }), p = t.page; await t.bench(); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); t.failSaves = true;
    await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=error]"); t.failSaves = false; await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 1, "saved once on retry"); await t.done("retry");
  },
  async "save as a guest, then sign in and come back"() {
    const t = await open(), p = t.page; await t.start("run_5k"); await p.fill("#t-m", "26"); await p.fill("#t-s", "00"); await p.click("#sex [data-value=f]"); await p.click(pick("compare", "age")); await p.fill("#age", "34"); await p.click("#rk-submit"); await t.results();
    await p.waitForFunction(() => window.BMAuth); await p.fill("#rk-score", "25:30"); await p.keyboard.press("Enter"); await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=local]"); eq(t.db.length, 0, "nothing sent yet");
    await p.click(".rk-b[data-dir='1']"); const now_ = await p.inputValue("#rk-score"); eq(await p.evaluate(() => BMAuth.queue().length + BMAuth.queue()[0].results.r_score), "1" + now_, "the kept copy follows the score");
    const before = [await t.text("#rk-sub"), await t.text("#rk-rank")].join(); await p.click(".bm-save [data-act=google]"); await p.waitForFunction(() => { const s = document.getElementById("rk-save"); return document.body.dataset.view === "results" && s && s.dataset.state === "saved"; }, null, { timeout: 10000 });
    eq(await p.inputValue("#rk-score"), now_, "same score after signing in"); eq([await t.text("#rk-sub"), await t.text("#rk-rank")].join(), before, "same group and rank"); eq(t.db.length, 1, "one row"); eq(t.db[0].results.r_score, now_, "the right one"); await t.done("guest");
  },
  async "reuses what a member already told other calculators"() {
    const t = await open({ signedIn: true, weights: [{ weight: 203, unit: "lb", logged_on: "2026-12-01" }], db: [{ id: "a", calculator: "vo2_max", inputs: { sex: "m", age: 34, units: "imperial" }, results: {}, calculated_at: "2026-12-01T00:00:00Z" }] }), p = t.page;
    await p.goto(URL_); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.waitForTimeout(300); await t.start("bench_press"); await p.click(pick("compare", "class")); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "sex"); eq(await p.inputValue("#bodyweight"), "203", "body weight"); await p.click(pick("compare", "age")); eq(await p.inputValue("#age"), "34", "age"); await t.done("reuse");
  },
  async "keyboard only, and touch"() {
    const t = await open(), p = t.page; await p.goto(URL_); await p.focus("#rk-tab-strength"); await p.keyboard.press("ArrowRight"); eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "arrows move the tabs"); await p.keyboard.press("Home");
    await p.focus("[data-test=bench_press]"); await p.keyboard.press("Space"); await p.focus("#rk-go"); await p.keyboard.press("Enter"); eq(await t.view(), "entry", "Enter opens the form"); await p.focus("#value"); await p.keyboard.type("315"); await p.focus("#sex [data-value=m]"); await p.keyboard.press("Enter"); await p.focus("#value"); await p.keyboard.press("Enter"); await t.results();
    await p.focus(".rk-b[data-dir='1']"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "320", "+ by keyboard"); await p.focus("#rk-score"); await p.keyboard.press("ArrowDown"); eq(await p.inputValue("#rk-score"), "315", "arrow keys in the field"); await t.done("keyboard");
    const u = await open({ context: { hasTouch: true, isMobile: true, deviceScaleFactor: 3 } }), q = u.page; await q.goto(URL_); await q.tap("[data-test=bench_press]"); await q.tap("#rk-go"); await q.fill("#value", "315"); await q.tap("#sex [data-value=m]"); await q.tap("#rk-submit"); await u.results(); await q.tap(".rk-b[data-dir='1']"); eq(await q.inputValue("#rk-score"), "320", "one tap is one step"); await u.done("touch");
  },
  async "data file missing: says so, and works on the next try"() {
    const t = await open(), p = t.page; let broken = true; await t.ctx.route("**/data/squat.json", (r) => broken ? r.fulfill({ status: 503, body: "" }) : r.continue()); await p.goto(URL_); await p.click("[data-test=squat]"); await p.click("#rk-go"); await p.fill("#value", "315"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit");
    await p.waitForFunction(() => /didn\u2019t load/.test(document.getElementById("rk-entry").textContent)); broken = false; await p.click("#rk-submit"); await t.results(); await t.done("offline");
  },
};

(async () => {
  browser = await chromium.launch(); const only = process.argv[2], names = Object.keys(CASES).filter((n) => !only || n.includes(only));
  await Promise.all([0, 1, 2, 3].map(async (k) => { for (let i = k; i < names.length; i += 4) try { await CASES[names[i]](); } catch (e) { fail++; console.log("  FAIL", names[i] + ":", String(e.message).split("\n").slice(0, 4).join(" | ")); } }));
  await browser.close(); console.log(`where-do-you-rank: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
