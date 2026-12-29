// Browser test: "Where Do You Rank?" (/where-do-you-rank/) from the home page to a saved, shared result.
//   npm ci, python3 -m http.server 8765 (in the repo), then node tests/where-do-you-rank.browser.js
// Supabase is answered by a fake that keeps its rows in memory, so nothing real is ever contacted.
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://localhost:8765", URL_ = BASE + "/where-do-you-rank/";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(a === b, m + (a === b ? "" : ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b)));
// What the page should say for a score, worked out here from the same data files.
global.BodymathRank = require("../assets/js/rank-engine.js"); const T = require("../assets/js/rank-tests.js");
const rankAt = (id, sex, v, u) => { const t = T.BY_ID[id], refs = BodymathRank.load(JSON.parse(fs.readFileSync(__dirname + "/../where-do-you-rank/data/" + id + ".json"))), r = T.pickGroup(t, refs, { sex, among: t.crowd || "" }), k = T.rank(r, v, u || T.unitOf(t, "imperial")); return { cap: T.caption(t, k), phrase: T.phrase(t, k) }; };
const B315 = rankAt("bench_press", "m", 315), B225 = rankAt("bench_press", "m", 225);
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
  t.view = () => page.evaluate(() => document.getElementById("rk-entry").open ? "entry" : document.body.dataset.view);      // "home", "results", or "entry" while the form is over either
  t.closed = () => page.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 5000 });
  t.results = async () => { await page.waitForFunction(() => document.body.dataset.view === "results" && !document.querySelector("#rk-entry[open]") && !document.querySelector("main[inert], main [inert]"), null, { timeout: 5000 }); };      // inert: the last result is still fading out
  t.error = () => page.evaluate(() => { const e = document.querySelector("#rk-entry .form-error"); return e && !e.hidden ? e.textContent.trim() : ""; });
  // Open a test's form from wherever they are. One that already has a result shows it: "Change my details" is its form.
  t.start = async (id) => {
    if (page.url() !== URL_) await page.goto(URL_);
    await t.to(id); if (await t.view() !== "entry") { await page.click("#rk-change"); await page.waitForSelector("#rk-entry[open]"); }
    await one();
  };
  // A lift's weight and reps are the ruler and stepper: #value and #reps only record them. Filling those in, in this file,
  // is done on the control itself: the exact weight is typed on its number, and the reps are counted up from one.
  const fill = page.fill.bind(page), W = "#rk-lift [data-part=weight]", R = "#rk-lift [data-part=reps]", lifting = () => page.evaluate(() => { const e = document.getElementById("rk-entry"); return e.open && e.dataset.kind === "lift"; });
  page.fill = async (sel, v, o) => {
    if (!/^#(value|reps)$/.test(sel) || !await lifting()) return fill(sel, v, o);
    if (sel === "#reps") { await page.press(R, "Home"); for (let i = 1; i < +v; i++) await page.press(R, "ArrowUp"); return; }
    if (await page.locator(".rk-exact").isHidden()) { if (/not set/.test(await page.getAttribute(W, "aria-valuetext"))) await page.press(W, "Enter"); await page.press(W, "Enter"); }
    await fill(".rk-exact", String(v));
  };
  // Reps start as a suggestion. Most cases are about something else: they did one.
  const one = async () => { if (await lifting() && !await page.inputValue("#reps")) { const at = await page.evaluateHandle(() => document.activeElement); await page.press(R, "Home"); await at.evaluate((n) => n.focus({ preventScroll: true })); } };      // without taking the keyboard
  // The picker: a test's button, on the home or above a result.
  t.pick = async (id) => { await page.click("#rk-tab-" + await page.evaluate((x) => RankTests.BY_ID[x].cat, id)); await page.click(`#rk-tests [data-test=${id}]`); };
  t.to = async (id) => {
    await t.pick(id);
    await page.waitForFunction((x) => document.getElementById("rk-entry").open ? document.getElementById("rk-how").dataset.test === x : (document.querySelector("#rk-tests [aria-current]") || { dataset: {} }).dataset.test === x, id);
    if (await t.view() === "entry") await one();
  };
  // Close the form, or go from a result to all tests.
  t.back = async () => {
    if (await t.view() === "entry") { await page.click("#rk-entry .rk-x"); return t.closed(); }
    await page.click("#rk-back"); await page.waitForFunction(() => document.body.dataset.view === "home");
  };
  t.bench = async (v) => { await t.start("bench_press"); await page.fill("#value", String(v || 315)); await page.click("#sex [data-value=m]"); await page.click("#rk-submit"); await t.results(); };
  return t;
}
const tall = async (p, want) => { for (let i = 0; i < 90; i++) { const [a, b] = [await p.textContent("#height"), want].map((x) => x.split("'").reduce((f, n) => f * 12 + parseInt(n), 0)); if (a === b) return; await p.click(`.rk-hb[data-dir="${a < b ? 1 : -1}"]`); } };      // 5'10"
const page_ = (p) => p.url();
const inches = (x) => x.split("'").reduce((f, n) => f * 12 + parseInt(n), 0);      // 5'10" -> 70
const pick = (g, v) => `#rk-entry .seg[data-name=${g}] [data-value="${v}"]`;

// A lift's form on a phone, with real fingers. say(): what a screen reader is told both numbers are.
async function ruler(id, opt = {}) {
  const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: opt.width || 390, height: opt.height || 844 }, ...(opt.motion ? { reducedMotion: "no-preference" } : {}) } }), p = t.page, s = await t.ctx.newCDPSession(p), wait = (ms) => p.waitForTimeout(ms);
  await p.addInitScript((iphone) => {
    window.buzz = []; if (!iphone) return Object.defineProperty(navigator, "vibrate", { configurable: true, value: (n) => { buzz.push([performance.now(), n]); return true; } });      // Android
    delete Navigator.prototype.vibrate; Object.defineProperty(HTMLInputElement.prototype, "switch", { configurable: true, get() { return this.hasAttribute("switch"); } });      // as Safari looks to haptics.js. What Safari then does can't be tried here
  }, !!opt.iphone);
  await p.goto(URL_ + (opt.query || "")); if (opt.motion) await wait(1500); await t.pick(id); await p.waitForSelector("#rk-entry[open]"); if (opt.motion) await wait(700); await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); await p.click("#sex [data-value=m]");
  const at = (part) => p.locator(`#rk-lift [data-part="${part}"]`).boundingBox(), touch = (type, x, y, timestamp) => s.send("Input.dispatchTouchEvent", { type, timestamp, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  return { t, p, wait, at, touch, tap: async (x, y) => { await touch("touchStart", x, y); await touch("touchEnd"); },
    say: async () => (await p.$$eval("#rk-lift [aria-valuetext]", (l) => l.map((n) => n.getAttribute("aria-valuetext")))).join(" | "),
    swipe: async (part, by, n, gap = 16) => { const b = await at(part), x = b.x + b.width / 2, y = b.y + b.height / 2; const t0 = Date.now() / 1000; await touch("touchStart", x, y, t0); for (let i = 1; i <= n; i++) await touch("touchMove", x + by * i / n, y, t0 + i * gap / 1000); await touch("touchEnd", 0, 0, t0 + (n * gap + (gap > 10 ? 110 : 4)) / 1000); } };      // the finger's own clock, however busy the machine. Slow: a pause before letting go, so it doesn't coast
}

async function theirs(width) {      // "YOU, TOP 11%" stayed over real results (Dec 2026)
  const card = (p) => p.evaluate(() => ({ line: document.getElementById("rk-lede").textContent, words: [...document.querySelectorAll("#rk-demo .rk-demo-l")].map((e) => e.textContent).join(), said: document.getElementById("rk-demo").getAttribute("aria-label"), private: !!document.getElementById("rk-demo").closest(".ph-no-capture") }));
  const corner = (p) => p.evaluate(() => (document.getElementById("rk-best-k").textContent + " " + document.getElementById("rk-pct").textContent).toUpperCase());
  // The two labels and YOU's square: on the card, off each other, and the corner words off the curve.
  const clear = (p) => p.evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), hero = box(document.getElementById("rk-hero")), [you, top] = [...document.querySelectorAll("#rk-demo .rk-demo-l")].map(box), sq = box(document.querySelector("#rk-demo .rk-sq")), off = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top + 3 || b.bottom <= a.top + 3;
    const path = document.querySelector("#rk-demo .rk-line"), at = path.getScreenCTM(), n = path.getTotalLength(); let hit = 0; for (let i = 0; i <= 300; i++) { const q = path.getPointAtLength(n * i / 300).matrixTransform(at); if (q.x > top.left && q.x < top.right && q.y > top.top + 3 && q.y < top.bottom - 3) hit++; }
    const line = document.getElementById("rk-lede"), r = document.createRange(); r.selectNodeContents(line); const h = document.getElementById("rk-hero").offsetHeight;
    return [[you, top].every((b) => b.left >= hero.left + 4 && b.right <= hero.right - 4 && b.top >= hero.top), off(you, top), off(sq, top), hit === 0, r.getClientRects().length === 1, h === 276].join(); });
  const good = "true,true,true,true,true,true";
    const t = await open({ context: { viewport: { width, height: 844 } } }), p = t.page; await p.goto(URL_); const first = await card(p); eq([first.line, first.words].join(), "Find out how many people you beat.,YOU,TOP 11%", "a first visit: the example");
    const go = async (id, sex, put, line, tab) => { await t.start(id); await p.click(`#sex [data-value=${sex}]`); for (const k in put) await p.fill(k, put[k]); await p.click("#rk-submit"); await t.results(); if (tab) await p.click("#rk-who [data-among='']"); const c = await corner(p); await t.back(); await p.waitForTimeout(60); const now = await card(p); eq([now.line, now.words, now.private].join(), [line, "YOU", c, true].join(), width + " " + id + ": theirs"); ok(now.said.includes("Your last result, " + line.slice(5)) && now.said.toUpperCase().includes(c), "and said: " + now.said); eq(await clear(p), good, `${width} ${id} ${c}: on the card, nothing on top of anything`); return c; };
    await go("bench_press", "m", { "#value": "185", "#reps": "5" }, "Your Bench Press vs lifters");
    eq(await p.evaluate(() => { const c = (s) => getComputedStyle(document.querySelector(s)).fill; return c("#rk-demo .rk-demo-l") === c("#rk-chart .rk-youl"); }), true, "in the color of their results, not the example's");
    await go("bench_press", "m", { "#value": "95", "#reps": "1" }, "Your Bench Press vs lifters"); await go("squat", "m", { "#value": "700", "#reps": "1" }, "Your Squat vs lifters"); await go("deadlift", "f", { "#value": "225", "#reps": "1" }, "Your Deadlift vs gen pop", true); await go("push_ups", "f", { "#value": "0" }, "Your Push-Ups vs lifters"); await go("pull_ups", "f", { "#value": "1" }, "Your Pull-Ups vs lifters");
    await go("one_mile", "m", { "#t-m": "5", "#t-s": "00" }, "Your Mile Time vs runners"); await go("run_5k", "f", { "#t-m": "45", "#t-s": "00" }, "Your 5K Time vs runners"); await go("resting_heart_rate", "m", { "#value": "48" }, "Your Resting Heart Rate"); await go("waist_circumference", "m", { "#value": "34" }, "Your Waist Circumference");
    const waist = await card(p); await p.reload(); await p.waitForFunction(() => !document.documentElement.classList.contains("loading") && !document.body.classList.contains("rk-wait")); await p.waitForTimeout(300); eq(JSON.stringify(await card(p)), JSON.stringify(waist), "a refresh keeps it"); eq(await clear(p), good, "drawn whole");
    await t.pick("squat"); await t.results(); await t.back(); eq((await card(p)).line, "Your Squat vs lifters", "it is the last one they looked at"); await p.goto(BASE + "/"); await p.goto(URL_); eq((await card(p)).words, "YOU,TOP 11%", "a link starts fresh"); await t.done("the opening graph at " + width);
}

const CASES = {
  async "home to result and back"() {
    const t = await open(), p = t.page;
    await p.goto(BASE + "/"); const tile = p.locator('a.tile[href="/where-do-you-rank/"]');
    eq((await tile.innerText()).replace(/\s+/g, " ").trim(), "Where Do You Rank?", "home tile");
    await tile.click(); await p.waitForURL(URL_);
    eq(await t.view(), "home", "opens on the picker");
    eq(await p.locator("#rk-tests [aria-current], #rk-tests [aria-pressed]").count(), 0, "Strength first, with nothing picked"); eq(await p.getAttribute("#rk-tab-strength", "aria-selected"), "true", "on Strength");
    eq(await p.locator("#rk-tests button").count(), 5, "5 strength tests"); for (const cat of ["cardio", "body", "strength"]) { await p.click("#rk-tab-" + cat); await p.waitForTimeout(400); ok(await p.evaluate(() => { const g = document.querySelector("#rk-tests .rk-grid"), a = g.getBoundingClientRect(), b = g.lastElementChild.getBoundingClientRect(); return Math.abs(a.right - b.right) < 1; }), cat + ": no gap after the last test"); }
    await t.bench(315);
    eq(await t.text("#rk-cap"), B315.cap, "what 315 beats"); ok(!/percentile|\d(st|nd|rd|th)\b/i.test(await p.locator(".rk-card").innerText()), "no percentile number on the card"); eq(await t.text(".rk-best"), "Top 2%", "the corner: what the line leaves over"); eq(await t.text("#rk-unit") + await t.text("#rk-score-u"), "Bench Press \u00b7 1RMlb", "a single is a 1RM"); eq(await p.evaluate(() => getComputedStyle(document.getElementById("rk-unit")).textTransform), "uppercase", "the test's name in capitals");
    ok(p.url() === URL_ && !/\d/.test(await p.title()), "nothing personal in the address or title");
    await t.back();
    await p.click(".site-header a.alltools"); await p.waitForURL(BASE + "/");
    await t.done("home");
  },
  async "all tests: the category and every result are still there; shared details stay"() {
    const t = await open(), p = t.page;
    await t.start("run_5k"); await p.fill("#t-m", "26"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    await t.back();
    eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "still on Cardio"); eq([await t.text("#rk-tests [data-test=run_5k]"), await p.getAttribute("#rk-tests [data-test=run_5k]", "aria-current")].join(), "5K Time 26:00,", "5K shows its time, and nothing is picked"); eq(await p.evaluate(() => document.activeElement.id), "rk-title", "the title has the focus");
    await p.click("[data-test=one_mile]"); eq(await p.getAttribute("#sex [data-value=f]", "aria-pressed"), "true", "sex carried over");
    await p.goBack(); await t.closed(); eq(await t.view(), "home", "browser Back closes the form");
    await p.click("#rk-tests [data-test=run_5k]"); await t.results(); eq(await p.inputValue("#rk-score"), "26:00", "one tap brings the result back"); await p.click("#rk-change"); eq(await p.inputValue("#t-m"), "26", "with its details");
    await t.done("back");
  },
  async "editing the score, and the What If stays separate"() {
    const t = await open(), p = t.page; await t.bench(315);
    const you = () => p.locator("#rk-chart").innerHTML(), what = await p.inputValue("#rk-what");
    eq(what + "|" + await t.text("#rk-then") + "|" + await p.getAttribute("#rk-range", "aria-valuetext"), "315|Slide to see where you\u2019d rank|315 lb, same as your result", "the What If starts on YOU"); ok(Math.abs(await p.evaluate(() => { const c = document.querySelector("#rk-chart svg").getBoundingClientRect(), q = document.querySelector("#rk-chart .rk-sq").getBoundingClientRect(), g = document.getElementById("rk-range"), b = g.getBoundingClientRect(); return (q.left + q.width / 2 - c.left) / c.width - g.value; })) < 0.06, "and the slider stands under it");
    const ghosts = () => p.$$eval("#rk-chart .rk-ghost", (l) => l.map((n) => +getComputedStyle(n).opacity).join()); eq(await ghosts(), "1,1", "the What If is there from the start"); eq(await p.$eval("#rk-chart .rk-whatl", (n) => n.textContent + " " + n.getAttribute("opacity")), "315 lb 1.000", "with their own number on it"); ok(await p.evaluate(() => { const q = document.querySelector("#rk-chart .rk-sq"), m = document.querySelector("#rk-chart .rk-lead").getAttribute("d").match(/^M([\d.]+) ([\d.]+)L/); return (d => d >= 6 && d < 14)(Math.hypot(m[1] - (+q.getAttribute("x") + 5), m[2] - (+q.getAttribute("y") + 5))); }), "coming off YOU's mark, without crossing it");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "320", "up arrow adds 5"); eq(await p.inputValue("#rk-what"), "320", "and an untouched What If stays with YOU"); eq(await p.textContent("#rk-chart .rk-whatl"), "320 lb", "and so does its number"); eq(await p.locator(".rk-card button").count(), 0, "no keys around the result");
    await p.click(".rk-num"); await p.keyboard.press("Control+A"); await p.keyboard.type("315"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "tap the number and type"); eq(await t.text("#rk-cap"), B315.cap, "the line follows"); await p.evaluate(() => document.activeElement.blur()); const gap = await p.locator(".rk-card").boundingBox(), word = await p.locator("#rk-unit").boundingBox(); await p.mouse.click(gap.x + gap.width - 60, word.y + word.height / 2); ok(await p.evaluate(() => document.activeElement.id !== "rk-score"), "the empty space beside the number is not the number");
    const rank = await t.text("#rk-cap");
    await p.fill("#rk-what", "405"); await p.keyboard.press("Enter");
    eq(await p.inputValue("#rk-score"), "315", "What If leaves the score alone"); eq(await t.text("#rk-cap"), rank, "and the rank");
    ok(+await p.inputValue("#rk-range") > 0.5, "slider follows the field");
    const box = await p.locator("#rk-range").boundingBox(); await p.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    ok(+await p.inputValue("#rk-what") < 250, "field follows the slider: " + await p.inputValue("#rk-what")); ok(/^Better than \d+% of men who lift$/.test(await t.text("#rk-then")), "a lower What If: " + await t.text("#rk-then")); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowDown"); ok(+await p.inputValue("#rk-what") < 250, "and a moved What If stays put when the result is edited");
    await p.fill("#rk-what", "315"); await p.keyboard.press("Enter"); eq(await t.text("#rk-then"), "Slide to see where you\u2019d rank", "the same score"); await p.waitForTimeout(450); eq(await p.textContent("#rk-chart .rk-whatl"), "315 lb", "back on YOU"); ok(!/NaN|undefined/.test(await you()), "coincident markers draw");
    await p.focus("#rk-range"); await p.keyboard.press("ArrowRight"); eq(await p.inputValue("#rk-what"), "320", "arrow key moves one step"); await p.keyboard.press("End"); await p.keyboard.press("Home");
    for (const v of ["", "abc", "99999", "-5"]) { await p.fill("#rk-score", v); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "bad score " + JSON.stringify(v) + " is put back"); }
    await p.fill("#rk-score", "405"); await p.keyboard.press("Enter"); await p.click("#rk-change"); eq(await t.view(), "entry", "change my details"); eq(await p.inputValue("#value"), "405", "the edited score is in the form");
    await t.done("editing");
  },
  async "entry: lifts, sets, units and mistakes"() {
    const t = await open(), p = t.page; await t.start("bench_press");
    await p.click("#rk-submit"); ok(/male or female/i.test(await t.error()), "sex needed"); eq(await t.view(), "entry", "stays on the form");
    await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/Enter the weight/.test(await t.error()), "empty: " + await t.error());
    await p.fill("#value", "0"); await p.click("#rk-submit"); ok(/Enter the weight/.test(await t.error()), "zero lb: " + await t.error());
    await p.fill("#value", "9999"); await p.click("#rk-submit"); ok(/from \d/.test(await t.error()), "9999 lb");
    await p.fill("#value", "315"); await p.click(pick("units", "metric")); eq(await p.inputValue("#value"), "142.9", "lb to kg"); await p.click(pick("units", "imperial")); eq(await p.inputValue("#value"), "315", "and back unchanged");
    await p.fill("#value", "185"); eq(await p.locator("#rk-how").count() && !!(await t.text("#rk-how")).trim(), true, "one line of advice");
    await p.fill("#value", ""); await p.click("#rk-submit"); ok(/Enter the weight/.test(await t.error()), "emptied: " + await t.error());
    await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "253", "225 x 5, as the 1-Rep Max calculator says it"); eq(await t.text("#rk-unit") + " " + await t.text("#rk-score-u"), "Bench Press \u00b7 Est 1RM lb", "marked as estimated");
    await p.click("#rk-change"); await p.click(pick("units", "metric")); await p.fill("#value", "100"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score") + await t.text("#rk-score-u"), "113kg", "100 kg x 5"); await p.click("#rk-change"); await p.click(pick("units", "imperial"));
    await p.fill("#reps", "1"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); await t.back(); await p.waitForTimeout(600);
    await t.done("entry");
  },
  async "entry: reps, times, height, pulse, FFMI"() {
    const t = await open(), p = t.page;
    await t.start("push_ups"); await p.fill("#value", "0"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "0", "zero reps rank");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowDown"); eq(await p.inputValue("#rk-score"), "0", "never below zero"); await p.fill("#rk-score", "12.5"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "0", "no half reps");
    await p.click("#rk-change"); await p.fill("#value", "12.5"); await p.click("#rk-submit"); ok(/whole reps/.test(await t.error()), "half reps refused"); await t.back();
    await t.start("pull_ups"); await p.fill("#value", "1"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); ok(+(await t.text("#rk-cap")).match(/\d+/)[0] > 75, "one pull-up is rare for a woman who lifts: " + await t.text("#rk-cap")); await t.back();
    await t.start("run_5k"); await p.fill("#t-m", "24:05"); eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), "24,05", "a pasted time fills the boxes"); await p.fill("#t-s", "75"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/Seconds/.test(await t.error()), "75 seconds refused");
    await p.fill("#t-s", "00"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "24:00", "5K"); ok(/^FASTER/.test(await t.text("#rk-cap")), "faster than"); await p.fill("#rk-what", "22:30"); await p.keyboard.press("Enter"); ok(/^Faster than [\d.]+% of men who run$/.test(await t.text("#rk-then")), "a faster What If: " + await t.text("#rk-then")); await t.back();
    await t.start("height"); await tall(p, "5'10"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "5'10\"", "height"); await p.fill("#rk-what", "6'1"); await p.keyboard.press("Enter"); ok(/^Taller than \d+% of men worldwide$/.test(await t.text("#rk-then")), "height: " + await t.text("#rk-then")); await t.back();
    await t.start("ffmi"); await p.fill("#value", "187.5"); eq(await t.text("#height"), "5'10\"", "height carried over"); await p.click("#sex [data-value=m]"); await p.click("label[for=bf]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "21.5", "FFMI worked out"); await t.back();
    await t.start("vo2_max"); await p.fill("#value", "45"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.locator("#rk-entry [data-field=age], #rk-entry [data-field=variant]:not([hidden])").count(), 0, "VO2 max asks for nothing else");
    await t.done("other entries");
  },
  async "all 13 tests, phones 320 and 390 wide and desktop"() {
    const V = { bench_press: 225, squat: 315, deadlift: 405, push_ups: 30, pull_ups: 8, vo2_max: 45, resting_heart_rate: 62, one_mile: 450, run_5k: 1560, height: 70, ffmi: 180, arm_circumference: 14, waist_circumference: 36 };
    await Promise.all([[320, 640], [390, 844], [1280, 900]].map(async ([width, height]) => {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page;
      for (const id of Object.keys(V)) {
        await t.start(id); const v = V[id]; 
        if (await p.isVisible("#t-m")) { await p.fill("#t-m", String(Math.floor(v / 60))); await p.fill("#t-s", "00"); if (await p.isVisible("#t-h")) { await p.fill("#t-h", String(Math.floor(v / 3600))); await p.fill("#t-m", String(Math.floor(v % 3600 / 60))); } }
        else if (id === "height") await tall(p, "5'10"); else await p.fill("#value", String(v)); if (id === "ffmi") await p.click("label[for=bf]");
        await p.click("#sex [data-value=m]");
        await p.click("#rk-submit"); await t.results();
        // The card and chart: nothing sideways, nothing cut off, no labels on top of each other.
        const bad = await p.evaluate(() => {
          const out = [], card = document.querySelector(".rk-card").getBoundingClientRect(), r = (e) => e.getBoundingClientRect();
          if (document.documentElement.scrollWidth > innerWidth) out.push("sideways scroll");
          document.querySelectorAll(".rk-top *, #rk-chart text").forEach((e) => { const b = r(e); if (b.width && (b.left < card.left || b.right > card.right + 0.5)) out.push("outside the card: " + (e.id || e.textContent)); });
          const cap = document.getElementById("rk-cap"), cb = r(cap); if (cap.getClientRects().length !== 1 || cb.height > 24 || cb.right > card.right - 8) out.push("caption not on one line: " + cap.textContent);
          const f = document.getElementById("rk-score"); if (f.scrollWidth > f.clientWidth + 1) out.push("score cut off");
          const labels = [...document.querySelectorAll("#rk-chart text")].map((e) => [e.textContent, r(e)]);
          labels.forEach((a, i) => labels.slice(i + 1).forEach((b) => { if (a[1].left < b[1].right - 1 && b[1].left < a[1].right - 1 && a[1].top < b[1].bottom - 3 && b[1].top < a[1].bottom - 3) out.push("labels overlap: " + a[0] + " / " + b[0]); }));
          document.querySelectorAll(".rk-stack:not([hidden]) :is(h2, p, .rk-rl, b, .rk-tab)").forEach((e) => { if (e.offsetWidth && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline")) out.push("cut off below: " + e.textContent); });
          document.querySelectorAll("#rk-picker .rk-tab, #rk-tests .rk-test").forEach((n) => { const a = r(n), tap = n.matches(".rk-tab") ? r(n.parentNode).height : a.height; if (tap < 44) out.push("too small to tap: " + n.textContent + " " + tap); [n, ...n.children].forEach((e) => { const w = document.createRange(); w.selectNodeContents(e); [...w.getClientRects()].forEach((b) => { if (b.left < a.left + 1 || b.right > a.right - 1 || b.top < a.top || b.bottom > a.bottom) out.push("words outside their button: " + n.textContent); }); }); });
          const on = document.querySelector("#rk-tests [aria-current]"); if (!on || !on.querySelector(".rk-ts")) out.push("the test on screen isn't marked with its result");
          return out.join("; ");
        });
        eq(bad, "", id + " at " + width); ok(/\d%/.test(await t.text("#rk-cap")), id + " has a rank");
        await t.back();
      }
      await t.done("13 tests at " + width);
    }));
  },
  async "Data & method"() {
    const t = await open(), p = t.page; await t.bench(); await p.click("#rk-method");
    ok(await p.isVisible("#rk-sheet[open]"), "opens"); const s = await t.text("#rk-sheet");
    ["Who you\u2019re compared with", "How to do the test", "How your rank is worked out", "Men around the world who train with weights", "1 in 17 men", "Brzycki", "not medical advice"].forEach((w) => ok(s.includes(w), "says " + w));
    await p.keyboard.press("Escape"); ok(!await p.isVisible("#rk-sheet"), "Escape closes it"); eq(await p.evaluate(() => document.activeElement.id), "rk-method", "focus returns");
    await t.done("method");
  },
  async "share: a story or a sticker, saved or sent"() {
    const init = () => { navigator.canShare = () => true; navigator.share = (d) => { window.shared = { keys: Object.keys(d).join(), n: d.files.length, type: d.files[0].type, name: d.files[0].name }; return window.sharing = createImageBitmap(d.files[0]).then((b) => { shared.size = b.width + "x" + b.height; }); }; };
    const ready = (p) => p.waitForFunction(() => [...document.querySelectorAll(".rk-shot img")].every((i) => i.naturalWidth)), size = (f) => { const b = fs.readFileSync(f); return b.readUInt32BE(16) + "x" + b.readUInt32BE(20); };
    const t = await open({ init }), p = t.page; await t.bench(); await p.fill("#rk-what", "500"); await p.keyboard.press("Enter"); await p.click("#rk-share"); await p.waitForSelector("#rk-share-sheet[open]"); await ready(p);
    const at = () => p.evaluate(() => ["#rk-kind-sticker", "#rk-kind-story", "#rk-dl", "#rk-send", ".rk-kinds", "#rk-prev"].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 10) / 10).join(); }).join(" ")), on = () => p.$$eval(".rk-kinds [aria-selected=true]", (l) => l.map((b) => b.textContent).join());
    eq(await on(), "Story", "opens on Story"); const was = await at(); ok(await p.evaluate(() => getComputedStyle(document.getElementById("rk-share-sheet"), "::backdrop").backdropFilter.includes("blur")), "over a blurred result");
    const alt = await p.getAttribute(".rk-shot[data-kind=story] img", "alt"); ok(alt.includes("Bench Press: 315 lb 1RM. " + B315.phrase) && !/500/.test(alt), "the real result, not the What If: " + alt);
    await p.click("#rk-send"); await p.waitForFunction(() => window.shared && shared.size); eq(JSON.stringify(await p.evaluate(() => window.shared)), JSON.stringify({ keys: "files", n: 1, type: "image/png", name: "bodymath-bench-press-story.png", size: "1080x1920" }), "Share sends the story, and only the picture");
    await p.click("#rk-kind-sticker"); await p.waitForTimeout(500); eq(await on(), "Sticker", "over to Sticker"); eq(await at(), was, "the tabs, the preview's place and the buttons don't move"); await p.evaluate(() => { window.shared = null; }); await p.click("#rk-send"); await p.waitForFunction(() => window.shared && shared.size); eq(await p.evaluate(() => shared.name + " " + shared.size), "bodymath-bench-press-sticker.png 1080x1080", "Share sends the sticker");
    await p.focus("#rk-kind-sticker"); await p.keyboard.press("ArrowRight"); eq(await on() + await p.evaluate(() => document.activeElement.id), "Storyrk-kind-story", "arrow keys move between them");
    await p.keyboard.press("Escape"); await t.closed(); eq(await p.evaluate(() => document.activeElement.id), "rk-share", "Escape closes it, and the focus returns"); await p.click("#rk-kind-sticker", { trial: true, timeout: 300 }).then(() => ok(false, "still there"), () => {});
    await p.click("#rk-share"); eq(await on(), "Story", "Story again next time"); await p.goBack(); await t.closed(); eq(await t.view(), "results", "Back closes it too"); await t.done("share sheet");
    const u = await open({ init: () => { navigator.canShare = undefined; navigator.share = undefined; } }), q = u.page; await u.bench(); await q.click("#rk-share"); await ready(q);
    for (const [kind, want] of [["story", "1080x1920"], ["sticker", "1080x1080"]]) { await q.click("#rk-kind-" + kind); eq(await q.textContent("#rk-dl span"), kind === "story" ? "Save image" : "Save sticker", "the button says what it saves"); const [d] = await Promise.all([q.waitForEvent("download"), q.click("#rk-dl")]); eq(d.suggestedFilename() + " " + size(await d.path()), `bodymath-bench-press-${kind}.png ${want}`, "saved"); }
    const corner = await q.evaluate(async () => { const out = {}; for (const k of ["story", "sticker"]) { const i = document.querySelector(`.rk-shot[data-kind=${k}] img`), c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const a = (x, y) => g.getImageData(x, y, 1, 1).data[3]; out[k] = [a(1, 1), a(c.width - 2, 1), a(1, c.height - 2), a(c.width - 2, c.height - 2), a(c.width / 2, 2), a(2, c.height / 2)].join(); } return out; });
    eq(corner.sticker + " / " + corner.story, "0,0,0,0,255,255 / 255,255,255,255,255,255", "the sticker's corners are see-through, the story's aren't"); await u.done("download");
  },
  async "each result keeps its own answers, comparison and What If"() {
    const t = await open(), p = t.page; await t.bench(185); const line = await t.text("#rk-cap");
    await t.pick("squat"); await p.waitForSelector("#rk-entry[open]"); await p.click("#sex [data-value=f]"); await p.click(pick("units", "metric")); await p.click("#rk-entry .rk-x"); await t.closed();
    const form = () => p.evaluate(() => [document.getElementById("value").value, document.getElementById("value-u").textContent, document.querySelector("#sex [aria-pressed=true]").textContent].join(" "));
    await p.click("#rk-change"); eq(await form(), "185 lb Male", "a form closed for another test doesn't change this one's details"); await p.click("#rk-submit"); await t.closed(); eq(await t.text("#rk-cap"), line, "nor its rank");
    await t.pick("squat"); await p.waitForSelector("#rk-entry[open]"); eq(await p.evaluate(() => document.querySelector("#sex [aria-pressed=true]").textContent), "Male", "a new test starts from the last details used"); await p.click("#rk-entry .rk-x"); await t.closed();
    await p.click("#rk-who button:last-child"); await p.fill("#rk-what", "250"); await p.keyboard.press("Enter"); const gen = await t.text("#rk-cap"); ok(gen !== line, "vs everyone");
    const now = async () => [await t.text("#rk-cap"), await p.inputValue("#rk-what"), await t.text("#rk-who [aria-pressed=true]")].join(" / ");
    await t.to("squat"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.closed(); await t.pick("bench_press"); await p.waitForFunction(() => /^Bench/.test(document.getElementById("rk-result-h").textContent)); eq(await now(), gen + " / 250 / Vs gen pop", "another test and back: the comparison and the What If are as they were");
    await p.click("#rk-change"); await p.fill("#value", "205"); await p.click("#rk-submit"); await t.closed(); ok(/^Better than .* who lift \/ 205 \/ Vs lifters$/i.test(await now()), "a new number opens on lifters, with the What If on it: " + await now()); await t.done("own answers");
  },
  async "the graph keeps one size, and the page only scrolls"() {
    const t = await open({ context: { reducedMotion: "no-preference", viewport: { width: 390, height: 700 } } }), p = t.page;
    // every frame of a wheel scroll down and back: how tall the graph is, and where the thing under it stands on the page
    const film = async (sel, below, high, what) => {
      await p.evaluate(([a, b]) => { window.F = []; window.filming = true; const r = (q) => document.querySelector(q).getBoundingClientRect(); (function f() { F.push([scrollY, r(a).height, document.querySelector(a + " svg").getBoundingClientRect().height, r(b).top + scrollY]); if (filming) requestAnimationFrame(f); })(); }, [sel, below]);
      await p.mouse.move(200, 400); for (const by of [10, -10]) for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, by); await p.waitForTimeout(30); }
      await p.waitForTimeout(200); const F = await p.evaluate(() => { filming = false; return F; });
      ok(Math.max(...F.map((x) => x[0])) > 60, what + ": the page scrolled"); ok(F.every((x) => x[1] === high && Math.abs(x[2] - high) < 0.5), `${what}: always ${high}px tall: ` + JSON.stringify([...new Set(F.map((x) => x[1] + "/" + x[2]))]));
      ok(F.every((x) => Math.abs(x[3] - F[0][3]) < 0.6), what + ": what is under it keeps its place on the page");
    };
    await p.goto(URL_); await p.waitForTimeout(2600); await film("#rk-demo", "#rk-picker", 164, "the example");
    await t.bench(315); await p.waitForTimeout(2300); await film("#rk-chart", ".rk-if", 173, "a result");
    await t.back(); await p.waitForTimeout(700); await film("#rk-demo", "#rk-picker", 164, "their own graph"); await t.done("one size");
  },
  async "the dotted line is under the rank, not under their number"() {
    const t = await open(), p = t.page, line = (sel) => p.evaluate((q) => { const c = getComputedStyle(document.querySelector(q), "::after"); return c.content === "none" ? "" : c.borderBottomStyle; }, sel);
    await t.bench(315); eq(await line(".rk-pct"), "dotted", "under the share"); eq(await line(".rk-num"), "", "not under the weight");
    await p.click("#rk-score"); eq(await p.evaluate(() => document.activeElement.id), "rk-score", "a tap still changes the weight");
    // a very strong result: YOU stands right under the share, and the line keeps clear of the word
    await t.back(); await t.start("pull_ups"); await p.click("#sex [data-value=m]"); await p.fill("#value", "30"); await p.click("#rk-submit"); await t.results();
    const gap = await p.evaluate(() => { const e = document.querySelector(".rk-pct"), line = e.getBoundingClientRect().bottom - parseFloat(getComputedStyle(e, "::after").bottom); return document.querySelector("#rk-chart svg").getBoundingClientRect().top + 17.2 - 10 - line; }); ok(gap >= 6, "the line is clear of YOU: " + gap); await t.done("underline");
  },
  async "Back, then Forward at once: the form that opens again works"() {
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(); await p.waitForTimeout(700);
    for (const wait of [0, 60, 120, 200]) {
      await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.waitForTimeout(600); await p.evaluate(() => history.back()); await p.waitForTimeout(wait); await p.evaluate(() => history.forward()); await p.waitForTimeout(900);
      eq(await t.view(), "entry", `open again after ${wait} ms`); await p.keyboard.press("Escape"); await t.closed().catch(() => {}); eq(await t.view(), "results", "and it closes"); await p.waitForTimeout(700);
    } await t.done("back forward");
  },
  async "share on short screens, and before the picture is ready"() {
    for (const [width, height] of [[844, 390], [1280, 620], [375, 553], [320, 568]]) {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page; await t.bench(); await p.click("#rk-share"); await p.waitForSelector("#rk-share-sheet[open]");
      for (const k of ["sticker", "story"]) { await p.click("#rk-kind-" + k); await p.waitForTimeout(60);
        const b = await p.evaluate((kind) => { const r = (q) => document.querySelector(q).getBoundingClientRect(), s = r(`.rk-shot[data-kind=${kind}]`); return { over: s.top - r(".rk-kinds").bottom, under: r("#rk-dl").top - s.bottom, foot: innerHeight - r("#rk-send").bottom, w: s.width, ratio: s.width / s.height, hit: ["#rk-kind-sticker", "#rk-kind-story", "#rk-dl", "#rk-send"].filter((q) => { const x = r(q), e = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return !e || !e.closest(q); }).join() }; }, k);
        ok(b.over >= 4 && b.under >= 4 && b.foot >= 0 && !b.hit && b.w > 60 && Math.abs(b.ratio - (k === "sticker" ? 1 : 0.5625)) < 0.01, `${width}x${height} ${k}: between the tabs and the buttons ` + JSON.stringify(b)); 
        ok(await p.evaluate(() => ["rk-dl", "rk-send"].every((id) => { const n = document.getElementById(id), r = document.createRange(), q = n.getBoundingClientRect(); r.selectNodeContents(n); const x = r.getBoundingClientRect(); return x.left - q.left >= 6 && q.right - x.right >= 6; })), `${width} ${k}: the buttons hold their words`); }
      await t.done("short share");
    }
    const t = await open({ init: () => { navigator.canShare = undefined; navigator.share = undefined; HTMLCanvasElement.prototype.toBlob = function () {}; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.shielded = !!this.closest(".ph-no-capture"); return c.call(this); }; } }), p = t.page; await t.bench(); await p.click("#rk-share"); await p.waitForSelector("#rk-share-sheet[open]");
    const [d] = await Promise.all([p.waitForEvent("download"), p.click("#rk-dl")]); const f = fs.readFileSync(await d.path()); eq(d.suggestedFilename() + " " + f.readUInt32BE(16) + "x" + f.readUInt32BE(20), "bodymath-bench-press-story.png 1080x1920", "a tap before it is ready still saves it"); eq(await p.evaluate(() => window.shielded), true, "the file's name stays out of analytics"); await t.done("early tap");
  },
  async "share: no star stands where it reads as part of a number"() {
    const t = await open(), p = t.page; await t.bench(10); await p.click("#rk-share");
    const left = await p.evaluate(() => { const c = document.querySelector(".rk-shot[data-kind=sticker] canvas"), d = c.getContext("2d").getImageData(30, 378, 24, 26).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 75) n++; return n; });
    eq(left, 0, "nothing beside 10 lb on the sticker"); await t.done("stars");
  },
  async "share: every word stays on its card, whatever the result"() {
    const t = await open(), p = t.page; await p.goto(URL_);
    const bad = await p.evaluate(async () => { const T = RankTests, E = BodymathRank, out = []; let n = 0, now = ""; await document.fonts.load('60px "VT323"');
      const f = CanvasRenderingContext2D.prototype.fillText; let row = {}; CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { if (document.fonts.check(this.font) && this.canvas.width === 1080 && this.getTransform().a === 1) { const w = this.measureText(s).width; if (x < 40 || x + w > 1042) out.push(now + ": " + s + " " + [x, x + w].map(Math.round)); (row[Math.round(y)] = row[Math.round(y)] || []).push([x, x + w, s]); if (parseInt(this.font) < 38) out.push(now + ": tiny " + s + " " + this.font); } return f.apply(this, arguments); };
      for (const test of T.TESTS) for (const ref of Object.values(E.load(await (await fetch("data/" + test.id + ".json")).json()))) for (const units of ["imperial", "metric"]) for (const q of [0.05, 12, 50, 88, 99.95]) {
        const unit = T.unitOf(test, units), g = T.limits(ref, unit), v = T.round(Math.max(g[0], Math.min(g[1], E.convert(ref.rankToScore(q), ref.unit, unit))), test.kind === "lift" || test.kind === "reps" || test.kind === "time" || test.kind === "height" ? 0 : 1), r = T.rank(ref, v, unit), b = T.best(test, r), cap = T.caption(test, r), m = cap.match(/^(.*?)(<?[\d.]+%)(.*)$/);
        for (const kind of ["story", "sticker"]) { now = [ref.id, unit, v, kind].join(" "); row = {}; n++; RankShare.draw(kind, { title: T.shareLabel(test, test.kind === "lift" || test.kind === "ffmi"), word: b.word, share: b.share, number: T.show(test, v, unit), unit: test.kind === "ffmi" ? "" : T.beside(test, unit, v), line: m ? m.slice(1) : [cap, "", ""], model: { ref, ax: T.axis(test, ref, unit, [v]), unitToStored: (x) => E.convert(x, unit, ref.unit), you: v, what: null } }); } }
      CanvasRenderingContext2D.prototype.fillText = f; return { n, out: out.slice(0, 8) }; });
    eq(bad.out.join(" | ") + (bad.n > 400), "true", bad.n + " cards"); await t.done("share words");
  },
  async "save, signed in; a changed score is a new result"() {
    const t = await open({ signedIn: true }), p = t.page; await t.bench(); await p.waitForFunction(() => window.BMAuth && BMAuth.user());
    await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 1, "one row"); eq(await t.text("#rk-save"), "Saved", "button says Saved");
    const r = t.db[0]; eq(r.calculator, "rank", "saved as rank"); eq(r.inputs.score + r.inputs.score_unit + r.inputs.test, "315lbbench_press", "inputs"); eq(r.results.r_rank + r.results.r_score, B315.phrase + "315 lb 1RM", "results"); ok(!("age" in r.inputs) && !("body_weight" in r.inputs), "unused details are not saved");
    await p.fill("#rk-what", "405"); await p.keyboard.press("Enter"); eq(await t.text("#rk-save"), "Saved", "What If doesn't unsave it");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.waitForFunction(() => document.getElementById("rk-save").textContent === "Save"); await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 2, "a second row"); eq(t.db[1].inputs.score, 320, "with the new score"); ok(t.db[0].client_id !== t.db[1].client_id, "its own id");
    await p.click("#rk-change"); await p.fill("#value", "300"); await p.evaluate(() => { document.getElementById("rk-submit").click(); document.getElementById("rk-save").click(); }); await p.waitForTimeout(700); eq([await t.text("#rk-save"), t.db.length, t.db[2] && t.db[2].inputs.score].join(), "Saved,3,300", "Save pressed the instant a result appears still counts, once"); await p.click("#rk-change"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(100); await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved");
    await p.goto(BASE + "/profile/"); await p.waitForSelector(".pf-extra"); ok(/Where you rank/.test(await t.text("[data-hist='x:rank']")) && /Bench Press\s*better than [\d.]+% of (wo)?men who lift/.test(await t.text("[data-hist='x:rank']")), "shown on the profile");
    await p.click("[data-hist='x:rank']"); await p.waitForTimeout(300); ok(/300 lb 1RM/.test(await p.innerText("body")), "and in its history"); await t.done("save");
  },
  async "save: each result in the history keeps its own Saved"() {
    for (const signedIn of [true, false]) {
      const t = await open({ signedIn }), p = t.page, st = (x) => p.waitForFunction((y) => document.getElementById("rk-save").textContent === y, x), rows = async () => signedIn ? t.db : p.evaluate(() => BMAuth.queue()); await t.bench(225); if (signedIn) await p.waitForFunction(() => window.BMAuth && BMAuth.user()); else await p.waitForFunction(() => window.BMAuth); await p.waitForTimeout(100);
      await p.click("#rk-save"); await st("Saved"); await t.to("squat"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(100); eq(await t.text("#rk-save"), "Save", "Squat isn't saved yet"); await p.goBack(); await p.waitForFunction(() => /^Bench/.test(document.getElementById("rk-result-h").textContent)); await st("Saved");
      await p.goForward(); await p.waitForFunction(() => /^Squat/.test(document.getElementById("rk-result-h").textContent)); await st("Save"); await p.click("#rk-save"); await st("Saved"); await p.waitForTimeout(200); eq((await rows()).map((x) => x.inputs.test + x.inputs.score).join(), "bench_press225,squat315", "both kept, neither overwritten"); await t.done("own card");
    }
  },
  async "save: a failed upload is kept and can be retried"() {
    const t = await open({ signedIn: true }), p = t.page; await t.bench(); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); t.failSaves = true;
    await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=error]"); t.failSaves = false; await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); eq(t.db.length, 1, "saved once on retry"); await t.done("retry");
  },
  async "save as a guest, then sign in and come back"() {
    const t = await open(), p = t.page; await t.start("run_5k"); await p.fill("#t-m", "26"); await p.fill("#t-s", "00"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    await p.waitForFunction(() => window.BMAuth); await p.fill("#rk-score", "25:30"); await p.keyboard.press("Enter"); await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=local]"); eq(t.db.length, 0, "nothing sent yet");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); const now_ = await p.inputValue("#rk-score"); eq(await p.evaluate(() => BMAuth.queue().length + BMAuth.queue()[0].results.r_score), "1" + now_, "the kept copy follows the score");
    const before = await t.text("#rk-cap"); await p.click(".bm-save [data-act=google]"); await p.waitForFunction(() => { const s = document.getElementById("rk-save"); return !!s && document.body.dataset.view === "results" && s.dataset.state === "saved"; }, null, { timeout: 10000 });
    eq(await p.inputValue("#rk-score"), now_, "same score after signing in"); eq(await t.text("#rk-cap"), before, "same group and rank"); eq(t.db.length, 1, "one row"); eq(t.db[0].results.r_score, now_, "the right one"); await t.done("guest");
  },
  async "reuses what a member already told other calculators"() {
    const t = await open({ signedIn: true, db: [{ id: "a", calculator: "vo2_max", inputs: { sex: "m", age: 34, units: "imperial" }, results: {}, calculated_at: "2026-12-01T00:00:00Z" }, { id: "b", calculator: "muscle_gain", inputs: { sex: "m", units: "imperial", "height-ft": "6", "height-in": "1" }, results: {}, calculated_at: "2026-11-01T00:00:00Z" }] }), p = t.page;
    await p.goto(URL_); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.waitForTimeout(300); await t.start("vo2_max"); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "sex"); await t.back(); await p.waitForTimeout(600); await t.start("height"); eq(await t.text("#height"), "6'1\"", "height"); await t.done("reuse");
  },
  async "Bench Press to Squat to a 5K and back, without typing anything twice"() {
    const t = await open(), p = t.page, h1 = () => t.text("#rk-result-h"), marks = () => p.$$eval("#rk-tests .rk-test", (l) => l.map((b) => (b.hasAttribute("aria-current") ? "*" : "") + b.textContent).join()), names = () => p.$$eval("#rk-tests .rk-tn", (l) => l.map((b) => b.textContent).join()), on = () => p.$eval("#rk-who [aria-pressed=true]", (b) => b.textContent);
    await p.goto(URL_); const order = { strength: "Bench Press,Squat,Deadlift,Push-Ups,Pull-Ups", cardio: "VO2 Max,Resting Heart Rate,Mile Time,5K Time", body: "Height,Muscle Mass,Arm Circumference,Waist Circumference" };
    const rows = () => p.$$eval("#rk-tests .rk-test", (l) => { const y = {}; l.forEach((b) => { const r = b.getBoundingClientRect(); (y[Math.round(r.top)] = y[Math.round(r.top)] || []).push(Math.round(r.width)); }); return Object.values(y).map((w) => w.length + (Math.max(...w) - Math.min(...w) <= 1 ? "" : " uneven")).join("+"); });
    const every = async (where) => { for (const cat of ["cardio", "body", "strength"]) { await p.click("#rk-tab-" + cat); eq(await names(), order[cat], where + ", " + cat); eq(await rows(), cat === "strength" ? "3+2" : "2+2", where + ", " + cat + " rows"); } }; await every("home");
    await t.to("bench_press"); eq(await t.view(), "entry", "a tap opens the form at once"); await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await marks(), "*Bench Press 253 lb,Squat,Deadlift,Push-Ups,Pull-Ups", "marked, with its score"); const bench = await t.text("#rk-cap"); await every("above a result"); eq([await h1(), await t.text("#rk-cap")].join(), "Bench Press: your result," + bench, "browsing categories leaves the result alone");
    await p.click("#rk-who [data-among='']"); await p.fill("#rk-what", "300"); await p.keyboard.press("Enter"); const then = await t.text("#rk-then"), cap = await t.text("#rk-cap");
    // one tap to Squat
    await p.click("[data-test=squat]"); await p.waitForSelector("#rk-entry[open]"); eq([await t.text("#sec-entry"), await p.inputValue("#value"), await p.getAttribute("#sex [data-value=m]", "aria-pressed")].join(), "Squat,,true", "its own empty form, knowing who they are");
    await p.fill("#value", "315"); await p.keyboard.press("Escape"); await t.closed(); eq([await h1(), await t.text("#rk-cap"), await p.inputValue("#rk-what"), await p.evaluate(() => document.activeElement.dataset.test)].join(), "Bench Press: your result," + cap + ",300,squat", "Escape: the Bench result as it was, focus back on Squat");
    await p.click("[data-test=squat]"); await p.click("#rk-entry .rk-x"); await t.closed(); eq(await p.evaluate(() => document.activeElement.dataset.test), "squat", "and so does the X"); await p.click("[data-test=squat]"); await p.waitForSelector("#rk-entry[open]"); await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); await p.mouse.click(195, 12); await t.closed(); eq(await h1(), "Bench Press: your result", "and a tap outside");
    await p.click("[data-test=squat]"); await p.fill("#value", "315"); await p.fill("#reps", "1"); await p.click("#rk-submit"); await p.waitForFunction(() => /^Squat/.test(document.getElementById("rk-result-h").textContent)); await t.results(); eq([await marks(), await on(), await p.inputValue("#rk-what")].join("|"), "Bench Press 253 lb,*Squat 315 lb,Deadlift,Push-Ups,Pull-Ups|Vs lifters|315", "Squat, with its own tab and What If");
    // two taps to the 5K
    await p.click("#rk-tab-cardio"); eq(await h1(), "Squat: your result", "still Squat"); await p.click("[data-test=run_5k]"); await p.fill("#t-m", "26"); await p.fill("#t-s", "00"); await p.click("#rk-submit"); await p.waitForFunction(() => /^5K/.test(document.getElementById("rk-result-h").textContent)); await t.results(); eq(await marks(), "VO2 Max,Resting Heart Rate,Mile Time,*5K Time 26:00", "a time under its name");
    // and back to Bench, nothing typed again
    await p.click("#rk-tab-strength"); await p.click("[data-test=bench_press]"); eq([await t.view(), await h1(), await p.inputValue("#rk-score"), await on(), await t.text("#rk-cap"), await p.inputValue("#rk-what"), await t.text("#rk-then"), await marks()].join("|"), ["results", "Bench Press: your result", "253", "Vs gen pop", cap, "300", then, "*Bench Press 253 lb,Squat 315 lb,Deadlift,Push-Ups,Pull-Ups"].join("|"), "Bench exactly as they left it"); eq(await t.text("#rk-unit"), "Bench Press \u00b7 Est 1RM", "still an estimate");
    await p.click("#rk-change"); eq([await p.inputValue("#value"), await p.inputValue("#reps")].join(), "225,5", "what they typed"); await p.click(pick("units", "metric")); eq(await p.inputValue("#value"), "102.1", "in kg"); await p.click("#rk-entry .rk-x"); await t.closed(); eq(await t.text("#rk-score-u"), "lb", "closed: the result keeps its unit"); await p.click("#rk-change"); eq(await p.inputValue("#value"), "225", "and the form the answers behind it"); await p.click("#rk-entry .rk-x"); await t.closed();
    // the score on the button follows an edit; the slider never touches it
    await p.fill("#rk-score", "275"); await p.keyboard.press("Enter"); await p.focus("#rk-range"); await p.keyboard.press("End"); ok(/^\*Bench Press 275 lb/.test(await marks()), "edited: " + await marks());
    // browser Back walks back through the results, then all tests keeps them all
    await p.goBack(); await p.waitForFunction(() => /^5K/.test(document.getElementById("rk-result-h").textContent)); eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "the tabs follow"); await p.goForward(); await p.waitForFunction(() => /^Bench/.test(document.getElementById("rk-result-h").textContent));
    await t.back(); eq(await marks(), "Bench Press 275 lb,Squat 315 lb,Deadlift,Push-Ups,Pull-Ups", "Back to all tests keeps every result"); await p.goBack(); eq(p.url() === URL_, false, "and the browser's Back leaves the tool from there"); await t.done("flow");
  },
  async "the example card: two labels in one style, never a result"() {
    for (const width of [390, 320, 430, 1280]) { const t = await open({ context: { viewport: { width, height: 844 } } }), p = t.page; await p.goto(URL_); await p.waitForTimeout(300);
      const l = await p.$$eval("#rk-demo .rk-demo-l", (n) => n.map((e) => { const c = getComputedStyle(e), b = e.getBoundingClientRect(), a = document.querySelector(".rk-hero-in").getBoundingClientRect(); return { text: e.textContent, style: [/VT323/.test(c.fontFamily), c.fontSize, c.fontWeight, c.letterSpacing].join(), color: c.fill, inside: b.left > a.left && b.right < a.right && b.bottom < a.bottom }; }));
      eq(l.map((x) => x.text).join(), "YOU,TOP 11%", "the labels at " + width); ok(l.every((x) => x.style === "true,20px,400,0.8px" && x.inside), "VT323 20px 400 0.8px, both: " + JSON.stringify(l)); eq(l[1].color, "rgb(255, 255, 255)", "TOP 11% is white"); ok(l[0].color !== l[1].color, "YOU isn't");
      ok(/example, not your result/.test(await p.getAttribute("#rk-demo", "aria-label")), "said to be an example"); eq(await p.evaluate(() => BMSaveSource.snapshot()), null, "and not a result");
      if (width === 390) { const b = await p.locator("#rk-hero").boundingBox(); ok(Math.abs(b.x - 14) <= 1 && Math.abs(b.width - 362) <= 1 && Math.abs(b.height - 276) <= 8, "the card's place: " + JSON.stringify(b)); }
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sideways at " + width); await t.done("example " + width); }
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await p.goto(URL_); await p.waitForTimeout(3600); eq(await p.locator("#rk-demo [opacity='0']").count(), 0, "it draws itself and ends finished"); await t.done("example draws");
  },
  async "the form stays in reach on short screens and with the keyboard up"() {
    for (const [w, h] of [[390, 420], [320, 568], [844, 390], [375, 667], [430, 932], [1280, 720]]) { const t = await open({ context: { viewport: { width: w, height: h } } }), p = t.page; await p.goto(URL_);
      for (const id of ["bench_press", "run_5k", "height", "ffmi"]) { await t.to(id); const b = await p.evaluate(() => { const r = document.getElementById("rk-submit").getBoundingClientRect(), x = document.querySelector("#rk-entry .rk-x").getBoundingClientRect(), s = document.querySelector("#rk-entry .rk-bottom-body"); return [r.top > 0 && r.bottom <= innerHeight, x.top >= 0 && x.width >= 44 && x.height >= 44, s.scrollWidth <= s.clientWidth, s.clientHeight > 60].join(); }); eq(b, "true,true,true,true", `${id} ${w}x${h}: the button and the X on screen, room to scroll the rest`); await t.back(); }
      await t.done("short " + w); }
  },
  async "height: one bar, from the average for the sex picked"() {
    const t = await open(), p = t.page, h = () => t.text("#height"); await t.start("height"); await p.click("#sex [data-value=m]"); eq(await h(), "5'9\"", "men"); await p.click("#sex [data-value=f]"); eq(await h(), "5'4\"", "women"); await p.click(pick("units", "metric")); eq(await h(), "162 cm", "in cm"); await p.click(pick("units", "imperial"));
    await p.click(".rk-hb[data-dir='1']"); eq(await h(), "5'5\"", "+ is an inch"); await p.click("#sex [data-value=m]"); eq(await h(), "5'5\"", "a height they set stays"); await p.click(pick("units", "metric")); eq(await h(), "165 cm", "converted"); await p.click(pick("units", "imperial")); eq(await h(), "5'5\"", "and back unchanged");
    await p.focus("#height"); await p.keyboard.press("ArrowUp"); eq(await h() + await p.getAttribute("#height", "aria-valuetext"), "5'6\"5 feet 6 inches", "arrow keys"); const b = await p.locator(".rk-hb[data-dir='-1']").boundingBox(); await p.mouse.move(b.x + 20, b.y + 20); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); ok(inches(await h()) < 65, "holding keeps going: " + await h()); await t.done("height bar");
  },
  async "how you stack up: by age, and never by body weight"() {
    const t = await open(), p = t.page, rows = () => p.locator("#rk-rows li").evaluateAll((l) => l.map((e) => e.children[0].textContent + " " + e.children[2].textContent)); await t.bench(135);
    const byAge = (await rows()).map((x) => parseInt(x.split(" ")[1])); eq((await rows()).map((x) => x.split(" ")[0]).join(), "18\u201329,30\u201339,40\u201349,50\u201359,60\u201369,70+", "ages first"); ok(byAge.slice(2).every((x, i) => x >= byAge[i + 1]) && byAge[5] > byAge[0], "older groups are easier to beat: " + byAge); eq(await t.text("#rk-stack-h"), "How you stack up by age", "what the box is"); ok(!/body ?weight/i.test(await p.innerText("main")), "no split by body weight");
    const before = (await rows()).join(); await p.fill("#rk-what", "405"); await p.keyboard.press("Enter"); eq((await rows()).join(), before, "a What If leaves it alone"); await p.fill("#rk-score", "315"); await p.keyboard.press("Enter"); await p.fill("#rk-score", "185"); await p.keyboard.press("Enter"); ok((await rows()).join() !== before, "a new score moves it"); await t.back(); await p.waitForTimeout(600);
    await t.start("push_ups"); await p.fill("#value", "30"); await p.click("#rk-submit"); await t.results(); eq((await rows()).length + await t.text("#rk-stack-h"), "6How you stack up by age", "every test has ages"); await t.done("stack");
  },
  async "keyboard only, and touch"() {
    const t = await open(), p = t.page; await p.goto(URL_); await p.focus("#rk-tab-strength"); await p.keyboard.press("ArrowRight"); eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "arrows move the tabs"); await p.keyboard.press("Home");
    await p.focus("[data-test=bench_press]"); await p.keyboard.press("Enter"); await p.waitForSelector("#rk-entry[open]"); eq(await p.evaluate(() => document.activeElement.id), "sec-entry", "Enter opens the form, on its name"); await p.focus("#rk-lift [data-part=reps]"); await p.keyboard.press("Home"); await p.focus("#sex [data-value=m]"); await p.keyboard.press("Enter"); await p.focus("#rk-lift [data-part=weight]"); await p.keyboard.press("Enter"); eq(await p.inputValue("#value"), "185", "Enter says yes to the suggestion"); await p.keyboard.press("Enter"); eq(await p.evaluate(() => document.activeElement.className), "rk-exact", "and Enter again types an exact one"); await p.keyboard.type("315"); await p.keyboard.press("Enter"); await t.results();
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "320", "arrow keys in the field"); await p.keyboard.press("ArrowDown"); eq(await p.inputValue("#rk-score"), "315", "arrow keys in the field"); await t.done("keyboard");
    const u = await open({ context: { hasTouch: true, isMobile: true, deviceScaleFactor: 3 } }), q = u.page; await q.goto(URL_); await q.tap("[data-test=bench_press]"); await q.waitForFunction(() => !document.body.classList.contains("rk-hush")); await q.fill("#value", "315"); await q.fill("#reps", "1"); await q.tap("#sex [data-value=m]"); await q.tap("#rk-submit"); await u.results(); await q.waitForFunction(() => !document.body.classList.contains("rk-hush")); const box = await q.locator(".rk-num").boundingBox(); await q.touchscreen.tap(box.x + box.width - 4, box.y + 6); eq(await q.evaluate(() => document.activeElement.id), "rk-score", "a tap on the unit edits the number too"); await q.fill("#rk-score", "320"); await q.keyboard.press("Enter"); eq(await q.inputValue("#rk-score"), "320", "typed on a phone"); await u.done("touch");
  },
  async "data file missing: says so, and works on the next try"() {
    const t = await open(), p = t.page; let broken = true; await t.ctx.route("**/data/squat.json", (r) => broken ? r.fulfill({ status: 503, body: "" }) : r.continue()); await p.goto(URL_); await p.click("[data-test=squat]"); await p.fill("#value", "315"); await p.fill("#reps", "1"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit");
    await p.waitForFunction(() => /didn\u2019t load/.test(document.getElementById("rk-entry").textContent)); broken = false; await p.click("#rk-submit"); await t.results(); await t.done("offline");
  },
  async "FFMI from weight, height and body fat"() {
    const t = await open(), p = t.page, slide = (v) => p.evaluate((x) => { const b = document.getElementById("bf"); b.value = x; b.dispatchEvent(new Event("input", { bubbles: true })); }, v), bf = () => t.text("#bf-out"), lean = () => t.text("#rk-lean");
    await t.start("ffmi"); ok(!await p.isVisible('[data-field=variant]'), "one way in: nothing to choose"); eq(await lean(), "Slide to set yours.", "no lean mass before it's theirs"); await p.click("#rk-submit"); ok(/male or female/.test(await t.error()), "sex first"); for (const [x, lo, eg] of [["f", "10", "140"], ["m", "3", "180"]]) { await p.click(`#sex [data-value=${x}]`); eq([await p.getAttribute("#bf", "min"), await t.text("#bf-lo"), await p.getAttribute("#value", "placeholder")].join(), lo + "," + lo + "%,e.g. " + eg, "the slider's end and the example fit who it is"); }
    await p.click("#sex [data-value=m]"); eq(await bf(), "20", "men start at 20%"); await p.click("#sex [data-value=f]"); eq(await bf(), "28", "women at 28%"); await p.click("#rk-submit"); ok(/Enter your weight/.test(await t.error()), "then weight: " + await t.error()); await p.click("#sex [data-value=m]");
    await p.fill("#value", "180"); eq(await lean(), "Slide to set yours.", "nor from a body fat they didn't choose"); await slide(20); eq(await lean(), "About 144 lb of lean mass.", "lean mass once they have"); await slide(15); eq(await bf() + await lean(), "15About 153 lb of lean mass.", "and as the slider moves"); await p.click("#sex [data-value=f]"); eq(await bf(), "15", "a body fat they set stays"); await p.click("#sex [data-value=m]");
    await p.click(".bf-guide summary"); eq(await p.locator(".bf-card").count(), 9, "9 example pictures"); await p.click('.bf-card[data-val="26"]'); eq(await bf() + await lean(), "26About 133 lb of lean mass.", "a picture sets it"); ok(await p.evaluate(() => document.querySelector('.bf-card[data-val="26"] img').getAttribute("src").includes("/m-26")), "men's pictures for men");
    await p.click(pick("units", "metric")); eq(await lean() + await bf(), "About 60 kg of lean mass.26", "in kg"); await p.click(pick("units", "imperial")); eq(await p.inputValue("#value"), "180", "and back"); await slide(20); await tall(p, "5'10"); await p.click("#rk-submit"); await t.results();
    eq([await p.inputValue("#rk-score"), await t.text("#rk-unit"), await t.text("#rk-cap")].join(), "20.7,Muscle Mass \u00b7 Est FFMI," + rankAt("ffmi", "m", 20.66).cap, "180 lb, 5'10\", 20% is 65.3 kg over 1.778 m squared"); eq(await p.evaluate(() => { const i = BMSaveSource.snapshot(); return [i.results.r_score, i.inputs.value, i.inputs.body_fat, i.inputs.estimated].join(); }), "FFMI 20.7 est.,180 lb,20,true", "saved as an estimate, not a 1RM"); await p.click("#rk-share"); await p.waitForSelector(".rk-shot[data-kind=story] img[src]"); ok(/^My FFMI: 20\.7 \(estimated\)\. More muscular/.test(await p.getAttribute(".rk-shot img", "alt")), "shared: " + await p.getAttribute(".rk-shot img", "alt")); await p.keyboard.press("Escape"); await t.closed(); ok(/fat off your weight/.test(await (async () => { await p.click("#rk-method"); return t.text("#rk-sheet"); })()), "the method says how"); await p.keyboard.press("Escape");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq([await p.inputValue("#rk-score"), await t.text("#rk-unit")].join(), "21,Muscle Mass \u00b7 FFMI", "an edited score isn't an estimate"); await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); eq([await p.inputValue("#value"), await bf(), await t.text("#height")].join(), "180,20,5'10\"", "their weight and body fat are left alone"); await p.fill("#value", "900"); await p.click("#rk-submit"); ok(/gives an FFMI of \d/.test(await t.error()), "too much: " + await t.error()); await t.done("ffmi");
  },
  async "FFMI as a guest: signing in brings back the same score and details"() {
    const t = await open(), p = t.page; await t.start("ffmi"); await p.fill("#value", "180"); await p.click("#sex [data-value=m]"); await p.click("#height"); await p.click(".bf-guide summary"); await p.click('.bf-card[data-val="15"]'); await p.click("#rk-submit"); await t.results(); await p.waitForFunction(() => window.BMAuth); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); const now_ = await p.inputValue("#rk-score"); await p.waitForTimeout(100); await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=local]");
    await p.click(".bm-save [data-act=google]"); await p.waitForFunction(() => { const s = document.getElementById("rk-save"); return !!s && document.body.dataset.view === "results" && s.dataset.state === "saved"; }, null, { timeout: 10000 });
    eq(await p.inputValue("#rk-score"), now_, "the edited score"); const i = t.db[0].inputs; eq([i.value, i.body_fat, i.height, t.db[0].results.r_test].join(), "180 lb,15,69 in,Muscle Mass", "saved with the real details"); await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); eq(await p.inputValue("#value") + await t.text("#bf-out"), "18015", "and back on the form"); await t.done("ffmi guest");
  },

  async "times typed key by key, with colons"() {
    const t = await open(), p = t.page;
    for (const [id, box, keys, want] of [["run_5k", "#t-m", "24:30", ",24,30"], ["one_mile", "#t-m", "7:45", ",7,45"], ["run_5k", "#t-m", "52.10", ",52,10"], ["run_5k", "#t-m", "2430", ",24,30"], ["run_5k", "#t-m", "1:05:00", ",65,00"], ["run_5k", "#t-m", "105:20", ",105,20"], ["run_5k", "#t-m", "65:00", ",65,00"], ["one_mile", "#t-m", "830", ",8,30"], ["one_mile", "#t-m", "1030", ",10,30"], ["one_mile", "#t-m", "10:05", ",10,05"], ["one_mile", "#t-m", "9000", ",90,00"], ["one_mile", "#t-m", "6230", ",62,30"], ["run_5k", "#t-m", "10500", ",105,00"], ["run_5k", "#t-m", "24305", ",24,30"]]) {
      await t.start(id); for (const b of ["#t-h", "#t-m", "#t-s"]) if (await p.isVisible(b)) await p.fill(b, "");
      await p.focus(box); await p.keyboard.type(keys); eq((await Promise.all(["#t-h", "#t-m", "#t-s"].map((b) => p.inputValue(b)))).join(), want, id + " " + keys); await t.back();
    }
    for (const [text, want] of [["2430", "24,30"], ["24:30", "24,30"], ["1:05:00", "65,00"], ["10500", "65,00"]]) {      // pasted into the first box
      await t.start("run_5k"); await p.fill("#t-m", ""); await p.fill("#t-s", ""); await p.focus("#t-m"); await p.evaluate((x) => { const e = document.getElementById("t-m"); e.value = x; e.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" })); }, text);
      eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), want, text + " pasted"); await t.back(); }
    // Going to the seconds on purpose: what is typed there stays there.
    for (const [m, s] of [["60", "0"], ["90", "0"], ["83", "5"]]) { await t.start("one_mile"); await p.fill("#t-m", ""); await p.fill("#t-s", ""); await p.focus("#t-m"); await p.keyboard.type(m); eq(await p.evaluate(() => document.activeElement.id), "t-s", "two digits move on to the seconds"); await p.click("#t-s"); await p.keyboard.type(s); eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), m + "," + s, `mile: ${m}, a tap on the seconds, then ${s}`); await t.back(); }
    for (const [m, s, want] of [["90", "00", "90,00"], ["90", "5", "90,5"], ["8", "30", "8,30"], ["24", "30", "24,30"]]) { await t.start(m > 60 || m === "8" ? "one_mile" : "run_5k"); await p.fill("#t-m", ""); await p.fill("#t-s", ""); await p.focus("#t-m"); await p.keyboard.type(m); await p.click("#sex [data-value=f]"); await p.click("#t-s"); await p.keyboard.type(s); eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), want, m + " then " + s); await t.back(); }
    await t.done("typed times");
  },
  async "the numbers under the graph stay inside the card and apart"() {
    await Promise.all([320, 390, 1280].map(async (width) => {
      const t = await open({ context: { viewport: { width, height: 844 }, reducedMotion: "reduce" } }), p = t.page;
      for (const [id, v] of [["run_5k", ["60", "00"]], ["run_5k", ["120", "00"]], ["run_5k", ["14", "00"]], ["one_mile", ["90", "00"]], ["one_mile", ["4", "10"]], ["bench_press", "700"], ["waist_circumference", "78"], ["vo2_max", "95"]]) {
        await t.start(id); await p.click("#sex [data-value=m]"); if (Array.isArray(v)) { await p.fill("#t-m", v[0]); await p.fill("#t-s", v[1]); } else await p.fill("#value", v); if (await p.isVisible("#reps")) await p.fill("#reps", "1"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(150);
        for (const vs of ["first", "last"]) {
          const tab = p.locator("#rk-who button")[vs](); if (await tab.isVisible().catch(() => false)) { await tab.click(); await p.waitForTimeout(250); }
          const r = await p.evaluate(() => { const c = document.querySelector("#rk-chart svg").getBoundingClientRect(), b = [...document.querySelectorAll("#rk-chart .rk-tick")].map((e) => e.getBoundingClientRect()).sort((x, y) => x.left - y.left); return { n: b.length, edge: Math.min(b[0].left - c.left, c.right - b[b.length - 1].right), gap: Math.min(...b.slice(1).map((x, i) => x.left - b[i].right)) }; });
          ok(r.n > 2 && r.edge >= 5 && r.gap >= 5, `${width} ${id} ${v} ${vs}: ` + JSON.stringify(r));
        }
        await t.back();
      }
      await t.done("numbers under the graph " + width);
    }));
  },
  async "a pulse nobody has at rest gets no rank and no share"() {
    await Promise.all([[320, 568], [390, 844], [1280, 900]].map(async ([width, height]) => {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page; await t.start("resting_heart_rate"); await p.click("#sex [data-value=m]"); await p.fill("#value", "200"); await p.click("#rk-submit"); await p.waitForTimeout(700);
      const said = await p.evaluate(() => { const e = [...document.querySelectorAll("#form *")].filter((n) => !n.children.length && /very high/.test(n.textContent) && n.offsetHeight).pop(), r = e && e.getBoundingClientRect(); return e ? [e.textContent.trim(), r.top >= 0 && r.bottom <= innerHeight].join("|") : "nothing"; });
      eq(said, "That\u2019s very high for a resting pulse. Sit still for five minutes and count again. Still over 140? Call a doctor.|true", width + " asks for a recount, in view");
      await p.fill("#value", "62"); await p.click("#rk-submit"); await t.results(); ok(/^LOWER THAN \d+% OF MEN WORLDWIDE$/.test(await t.text("#rk-cap")), width + " then ranks a real one: " + await t.text("#rk-cap"));
      for (const box of ["#rk-score", "#rk-what"]) { await p.fill(box, "200"); await p.waitForTimeout(500); ok(/^Enter 25 to 140 bpm$/i.test(await t.text(box === "#rk-score" ? "#rk-cap" : "#rk-then")), width + " " + box + " says what fits"); await p.press(box, "Enter"); await p.waitForTimeout(200); ok(/^62/.test(await p.inputValue(box)), width + " " + box + " goes back to 62: " + await p.inputValue(box)); }
      await t.done("pulse " + width);
    }));
  },
  async "typing a score: half-typed numbers leave nothing behind"() {
    const t = await open(), p = t.page, ticks = () => p.evaluate(() => [...document.querySelectorAll("#rk-chart .rk-tick")].map((e) => e.textContent + "@" + Math.round(e.getAttribute("x"))).join()); await t.bench(315);
    const type = async (sel, v) => { await p.click(sel); await p.waitForTimeout(50); await p.keyboard.press("Control+A"); await p.keyboard.type(v); }, first = await ticks();
    await type("#rk-what", "415"); await p.keyboard.press("Enter"); const typed = await ticks(); eq(typed, first, "415 typed doesn't rescale the axis");
    await type("#rk-score", "99999"); ok(/ENTER \d+ TO/.test(await t.text("#rk-cap")), "says what fits: " + await t.text("#rk-cap")); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "too big goes back to 315"); ok(/^ENTER \d+ TO/.test(await t.text("#rk-cap")), "and it still says why"); await p.waitForTimeout(3100); eq(await t.text("#rk-cap"), B315.cap, "and its caption, a moment later"); eq(await ticks(), first, "and its axis");
    eq(await p.evaluate(() => document.activeElement.id), "rk-score", "Enter keeps the keyboard in the field"); for (let i = 0; i < 4; i++) await p.keyboard.press("Backspace"); await p.keyboard.press("Tab"); eq(await p.inputValue("#rk-score"), "315", "an emptied field goes back to 315");
    await p.click("#rk-change"); eq(await p.inputValue("#value"), "315", "the form was never told 31"); await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results();
    const ink = () => p.evaluate(() => getComputedStyle(document.getElementById("rk-cap")).color), cyan = await ink(); await type("#rk-score", "99999"); await p.keyboard.press("Tab"); ok(await ink() !== cyan, "a note about the number doesn't look like a result"); eq(await p.inputValue("#rk-score"), "253", "an estimated max comes back"); ok(/Est 1RM/.test(await t.text("#rk-unit")), "still marked as estimated"); await type("#rk-score", "253"); await p.keyboard.press("Tab"); eq(await t.text("#rk-unit"), "Bench Press \u00b7 Est 1RM", "typing the same number again changes nothing"); await type("#rk-score", "9999"); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "255", "the arrow steps from the real score, not a half-typed one"); await p.click("#rk-change"); await p.fill("#value", "850"); await p.fill("#reps", "10"); await p.click("#rk-submit"); ok(/estimated 1-rep max of 1,133 lb\. We can rank 10 to 785 lb/.test(await t.error()), "says why 850 x 10 is too much: " + await t.error()); await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); await p.click("#rk-change"); eq(await p.inputValue("#reps"), "5", "still five reps in the form"); eq(await p.inputValue("#value"), "225", "with its weight");
    await p.click(pick("units", "metric")); await p.fill("#reps", "1"); await p.fill("#value", "100"); await p.click("#rk-submit"); await t.results(); await type("#rk-score", "142,5"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "142.5", "a decimal comma"); await t.done("typing");
  },
  async "going back: double taps, the open sheet, and a form closed after changes"() {
    const t = await open({ signedIn: true }), p = t.page;
    for (const gap of [0, 80, 250]) { await t.bench(315); await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); await p.locator("#rk-back").scrollIntoViewIfNeeded(); const b = await p.locator("#rk-back").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.mouse.click(x, y); await p.waitForTimeout(gap); await p.mouse.click(x, y); await p.waitForTimeout(400); eq(p.url() + await t.view(), URL_ + "home", "a double tap stays on the tests, " + gap + " ms"); await p.waitForTimeout(400); }
    await t.bench(315); await p.click("#rk-method"); await p.goBack(); ok(!await p.evaluate(() => document.getElementById("rk-sheet").open), "Back closes the sheet"); eq(await t.view(), "results", "on the result");
    await p.click("#rk-change"); await p.click("#sex [data-value=f]"); await p.click(pick("units", "metric")); await p.fill("#value", "60"); await p.goBack(); await t.closed(); await p.waitForFunction(() => window.BMAuth && BMAuth.user());
    await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); const r = t.db[0]; eq([r.inputs.sex, r.inputs.units, r.inputs.value, r.results.r_rank].join(), "m,imperial,315 lb," + B315.phrase, "saves the answers behind the result, not unsubmitted ones");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.focus("#rk-range"); const what = await p.inputValue("#rk-what"); await p.keyboard.press("Enter"); eq([await p.inputValue("#rk-score"), await p.inputValue("#rk-what")].join(), "320," + what, "Enter on the slider changes nothing"); await t.done("going back");
  },
  async "a slow file only ever submits its own test"() {
    const t = await open(), p = t.page; let free; const held = new Promise((r) => { free = r; }); await t.ctx.route("**/data/squat.json", async (r) => { await held; await r.continue(); });
    await p.goto(URL_); await p.click("[data-test=squat]"); await p.fill("#value", "315"); await p.fill("#reps", "1"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/One second/.test(await t.text("#rk-submit")), "waits"); await t.back(); await p.waitForTimeout(600);
    await t.start("push_ups"); eq(await t.text("#rk-submit"), "See where I rank", "the next test isn't waiting"); await p.fill("#value", "3"); free(); await p.waitForTimeout(400); eq(await t.view(), "entry", "and isn't submitted for them"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "3", "until they ask"); await t.done("slow");
  },
  async "errors are on screen, and tied to their field"() {
    for (const [width, height] of [[375, 667], [390, 664], [320, 568], [1280, 720]]) {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page; await t.start("bench_press"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit");
      const e = await p.locator("#rk-error").boundingBox(); ok(e && e.y >= 0 && e.y + e.height <= height, `message visible at ${width}x${height}: ` + JSON.stringify(e)); ok(/rk-error/.test(await p.getAttribute("#rk-lift [data-part=weight]", "aria-describedby")), "described by it");
      await p.fill("#value", "315"); ok(!/rk-error/.test(await p.getAttribute("#value", "aria-describedby") || "") && !await p.getAttribute("#value", "aria-invalid"), "cleared on typing");
      await p.focus(pick("units", "metric")); await p.keyboard.press("Enter"); ok(await p.evaluate(() => document.activeElement.closest(".seg")?.dataset.name === "units"), "units keep the keyboard"); await t.done("errors " + width);
    }
  },
  async "the first screen is in the HTML, exactly as the script draws it"() {
    const t = await open({ context: { javaScriptEnabled: false } }), u = await open(), get = (p) => p.locator("#rk-picker").evaluate((e) => e.innerHTML.replace(/>\s+</g, "><").replace(/\s+/g, " "));
    await t.page.goto(URL_); await u.page.goto(URL_); await u.page.waitForTimeout(400); const drawn = async () => { await u.page.click("#rk-tab-body"); await u.page.click("#rk-tab-strength"); return get(u.page); };
    const flat = (h) => h.replace(/<(\w+)((?: [\w-]+="[^"]*")*)>/g, (m, n, a) => "<" + n + (a.match(/ [\w-]+="[^"]*"/g) || []).sort().join("") + ">");
    const raw = (await (await u.page.request.get(URL_)).text()).match(/id="rk-picker"[^>]*>([\s\S]*?)<\/section>/)[1].replace(/<!--[\s\S]*?-->/g, "").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();
    eq(flat(await drawn()).trim(), flat(raw), "the page trip measures the real panel before the scripts have run"); await t.ctx.close(); await u.done("static picker");
  },
  async "steps and the What If move in one piece, frame by frame"() {
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.start("bench_press"); await p.fill("#value", "250"); await p.click("#sex [data-value=m]"); await p.waitForTimeout(500);
    const frames = (a, b) => a ? Math.max(1, (b - a) / 16.7) : 1;      // in 60 Hz frames of real time: a busy machine that drops one has not made the page jump
    const watch = (sel) => p.evaluate((sel) => { const list = window.steps_ = [], o = (n) => +getComputedStyle(n).opacity; const go = (at) => { if (window.steps_ !== list) return; const mark = document.querySelector(".site-header .brand-mark"), pick = document.getElementById("rk-picker"), res = document.getElementById("results"), home = res.hidden || document.body.classList.contains("rk-leaving"), kept = sel === "picker" ? pick : mark; /* rk-leaving: switched on early for analytics, and not on the screen yet */ list.push({ at: at || 0, y: kept.getBoundingClientRect().top, clear: o(document.querySelector(".site-header")) * o(mark) * (sel === "picker" ? o(pick) : 1), form: home ? o(document.getElementById("rk-hero")) : o(res), view: home ? "home" : document.getElementById("rk-result-h").textContent }); requestAnimationFrame(go); }; go(); }, sel);
    const seen = async () => { await p.waitForFunction(() => window.steps_.at(-1).form === 1, null, { timeout: 2000 }).catch(() => {}); return p.evaluate(() => { const s = window.steps_; window.steps_ = null; return s; }); };      // a busy machine may still be fading in: calmly() says if it never does
    const calmly = (s, what) => { ok(s.every((f) => f.clear === 1), what + ": what stays never blinks"); const jump = Math.max(...s.slice(1).map((f, i) => Math.abs(f.y - s[i].y) / frames(s[i].at, f.at))); ok(jump < 14, what + ": it never jumps (" + jump.toFixed(1) + "px in a frame)"); const at = s.findIndex((f, i) => i && f.view !== s[i - 1].view); if (at > 0 && s[at].at - s[at - 1].at < 40) ok(s[at].form < 0.5 && s[at - 1].form < 0.5, what + ": the page changes while nothing is showing: " + [s[at - 1].form, s[at].form]); ok(s.at(-1).form === 1, what + ": and it all comes back"); };
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100); eq(await p.evaluate(() => scrollY), 0, "from the top: tapping the tile may have scrolled the page, and that is the next case");
    await watch(); await p.locator("#rk-submit").dispatchEvent("click"); await p.waitForTimeout(700); calmly(await seen(), "see where I rank"); eq(await p.evaluate(() => scrollY + String(document.querySelector("main").inert)), "0false", "at the top, and live again");
    await p.waitForTimeout(1500); await t.to("squat"); await p.fill("#value", "315"); await p.waitForTimeout(500); await watch("picker"); await p.locator("#rk-submit").dispatchEvent("click"); await p.waitForTimeout(800); calmly(await seen(), "a second lift: the tests stay where they are"); await p.waitForTimeout(1200); await watch("picker"); await p.click("[data-test=bench_press]"); await p.waitForTimeout(800); calmly(await seen(), "back to the first in one tap"); await p.waitForTimeout(300);
    // the slider, dragged slowly from one end to the other: nothing may hop
    const b = await p.locator("#rk-range").boundingBox(), x = (f) => b.x + 12 + (b.width - 24) * f; await p.mouse.move(x(0.98), b.y + b.height / 2); await p.mouse.down();
    await p.evaluate(() => { const l = window.drag_ = []; const go = (at) => { if (window.drag_ !== l) return; const w = document.querySelector("#rk-chart .rk-whatl"), d = document.querySelector("#rk-chart .rk-dia"), q = document.getElementById("rk-ask").getBoundingClientRect(); l.push([+w.getAttribute("x") + w.textContent.length * 3.6, +w.getAttribute("y"), +d.getAttribute("d").match(/^M([\d.]+)/)[1], q.left, at || 0, +w.getAttribute("opacity")]); requestAnimationFrame(go); }; go(); });
    const svg = await p.evaluateHandle(() => document.querySelector("#rk-chart svg")); for (let i = 0; i <= 150; i++) { await p.mouse.move(x(0.98 - 0.94 * i / 150), b.y + b.height / 2); await p.waitForTimeout(8); } await p.mouse.up(); const drag = await p.evaluate(() => { const l = window.drag_; window.drag_ = null; return l; });
    const most = (k) => Math.max(...drag.slice(1).map((f, i) => Math.abs(f[k] - drag[i][k]) / frames(drag[i][4], f[4]))); ok(drag.length > 60 && most(2) < 14, "the diamond follows the finger: " + most(2).toFixed(1)); const shown = (i) => Math.min(drag[i][5], drag[i + 1][5]) > 0.35, slid = Math.max(...drag.slice(1).map((f, i) => shown(i) ? Math.abs(f[0] - drag[i][0]) / frames(drag[i][4], f[4]) : 0)); ok(slid < 26, "its label glides, and only changes sides while it is out of sight: " + slid.toFixed(1)); const hop = Math.max(...drag.slice(1).map((f, i) => !shown(i) ? 0 : Math.abs(f[1] - drag[i][1]) - 2.7 * Math.max(Math.abs(f[0] - drag[i][0]), Math.abs(f[2] - drag[i][2])))); ok(hop < 1.6, "up and down it climbs at a steady pace, however fast the finger is: " + hop.toFixed(1)); ok(most(3) < 0.1, "the question around the number stands still: " + most(3)); ok(await svg.evaluate((s) => s.isConnected), "and the chart isn't redrawn"); await t.done("steps");
  },
  async "scrolled part-way, interrupted, or changing category: still one clean movement"() {
    for (const [h, y] of [[750, 127], [664, 140], [664, 213]]) {
      const t = await open({ context: { reducedMotion: "no-preference", viewport: { width: 390, height: h } } }), p = t.page; await t.bench(225); await p.waitForTimeout(500); await p.evaluate((to) => scrollTo(0, to), y); await p.evaluate(() => document.querySelector("[data-test=squat]").click()); await p.waitForSelector("#rk-entry[open]"); await p.fill("#value", "315"); await p.fill("#reps", "1"); await p.waitForTimeout(500);
      await p.evaluate(() => { document.activeElement.blur(); window.over_ = 0; const back = document.querySelector(".site-header .brand-mark"), tile = document.querySelector("#rk-picker .rk-tabs"), head = document.querySelector(".site-header"); const go = () => { if (+getComputedStyle(head).opacity > 0.05 && tile.getBoundingClientRect().top < back.getBoundingClientRect().bottom && back.getBoundingClientRect().bottom > 0) window.over_ += 1; if (window.over_ != null) requestAnimationFrame(go); }; go(); });
      await p.locator("#rk-submit").dispatchEvent("click"); await p.waitForTimeout(700); eq(await p.evaluate(() => window.over_), 0, `${h} tall, scrolled ${y}: the tests never slide over the header`); await t.done("scrolled");
    }
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(250); await p.waitForTimeout(1900); const b = await p.locator("#rk-range").boundingBox(), x = (f) => b.x + 12 + (b.width - 24) * f;
    await p.evaluate(() => { const l = window.v_ = []; const go = () => { l.push(+document.getElementById("rk-range").value); requestAnimationFrame(go); }; document.getElementById("rk-range").addEventListener("input", go, { once: true }); });
    await p.locator("#rk-who button[aria-pressed=false]").click(); await p.mouse.move(x(0.6), b.y + 24); await p.mouse.down(); for (let i = 1; i <= 25; i++) { await p.mouse.move(x(0.6 - 0.4 * i / 25), b.y + 24); await p.waitForTimeout(12); } await p.mouse.up();
    ok(await p.evaluate(() => window.v_.length > 8 && window.v_.every((v, i) => !i || v <= window.v_[i - 1] + 1e-6)), "dragging while the curve changes group: the thumb only follows the finger"); await t.done("interrupted");
    const u = await open({ context: { reducedMotion: "no-preference" } }), q = u.page; await q.goto(URL_); await q.waitForTimeout(400); await q.click("#rk-tab-cardio"); await q.click("#rk-tab-body"); await q.click("#rk-tab-strength"); await q.waitForTimeout(500);
    eq(await q.evaluate(() => { const g = document.querySelector("#rk-tests .rk-grid"); return [g.children.length, getComputedStyle(g).opacity, g.firstElementChild.dataset.test].join(); }), "5,1,bench_press", "quick taps through the categories end on the right buttons, fully shown");
    await q.evaluate(() => { document.getElementById("rk-tab-body").click(); document.querySelector("#rk-tests .rk-test").click(); }); await q.waitForTimeout(500); eq([await u.view(), await q.locator("#rk-tests .rk-test").first().textContent()].join(), "home,Height", "a tap on a button that is on its way out opens nothing"); await q.click("[data-test=height]"); eq(await u.text("#sec-entry"), "Height", "and the new ones work"); await u.done("quick category");
  },
  async "the What If label is on the side its number belongs on, both ways across YOU"() {
    const t = await open(), p = t.page;
    for (const [id, val] of [["bench_press", { "#value": "208" }], ["run_5k", { "#t-m": "26", "#t-s": "00" }]]) {
      await t.start(id); for (const k in val) await p.fill(k, val[k]); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
      const wrong = await p.evaluate(async () => { const g = document.getElementById("rk-range"), home = +g.value, out = [], read = (s) => { const n = document.querySelector(s); return +n.getAttribute("x"); };
        for (const way of [1, -1, 1]) for (let d = -0.05; d <= 0.0501; d += 0.0025) { g.value = home + way * d; g.dispatchEvent(new Event("input", { bubbles: true })); if (document.getElementById("rk-then").textContent.startsWith("Slide")) continue; const l = document.querySelector("#rk-chart .rk-whatl"), mid = +l.getAttribute("x") + l.textContent.length * 3.6; if ((mid > read("#rk-chart .rk-sq") + 5) !== (way * d > 0)) out.push(l.textContent); }
        return out; });
      eq(wrong.join(), "", id); await t.back(); await p.waitForTimeout(100); }
    // Passing the word YOU on the way across, the label is out of sight, outline and all.
    const u = await open({ context: { reducedMotion: "no-preference" } }), q = u.page; await u.start("resting_heart_rate"); await q.fill("#value", "68"); await q.click("#sex [data-value=m]"); await q.click("#rk-submit"); await u.results(); await q.waitForTimeout(1900);
    const over = await q.evaluate(async () => { const g = document.getElementById("rk-range"), home = +g.value, out = []; let met = 0; const go = (v) => { g.value = v; g.dispatchEvent(new Event("input", { bubbles: true })); };
      for (const [a, b] of [[0.03, -0.03], [-0.03, 0.03]]) { go(home + a); await new Promise((r) => setTimeout(r, 300)); go(home + b); for (let i = 0; i < 24; i++) { await new Promise(requestAnimationFrame); const l = document.querySelector("#rk-chart .rk-whatl"), m = l.getBBox(), y = document.querySelector("#rk-chart .rk-youl").getBBox(); if (+getComputedStyle(l).opacity < 0.5) met++; if (m.x < y.x + y.width && m.x + m.width > y.x && m.y + 3 < y.y + y.height && m.y + m.height > y.y + 3) { if (+getComputedStyle(l).opacity > 0.05) out.push(l.textContent + " " + getComputedStyle(l).opacity); } } }
      return [met > 0, out.join()].join("|"); });
    eq(over, "true|", "never over the word YOU"); await u.done("across YOU");
    // Dragged back and forth across YOU at any speed, no frame shows a number on the side it doesn't belong on, however faint.
    const v = await open({ context: { reducedMotion: "no-preference" } }), w = v.page; await v.start("bench_press"); await w.fill("#value", "185"); await w.fill("#reps", "5"); await w.click("#sex [data-value=m]"); await w.click("#rk-submit"); await v.results(); await w.waitForTimeout(1900);
    const stray = await w.evaluate(async () => { const g = document.getElementById("rk-range"), home = +g.value, out = new Set(); let faint = 0; const go = (v) => { g.value = v; g.dispatchEvent(new Event("input", { bubbles: true })); };
      for (const [d, frames] of [[0.12, 2], [0.12, 5], [0.12, 8], [0.05, 30], [0.03, 3]]) for (const way of [1, -1, 1, -1]) { go(home + way * d); for (let i = 0; i < frames; i++) { await new Promise(requestAnimationFrame); const l = document.querySelector("#rk-chart .rk-whatl"), o = +l.getAttribute("opacity"), n = parseFloat(l.textContent), mid = +l.getAttribute("x") + l.textContent.length * 3.6, right = mid > +document.querySelector("#rk-chart .rk-sq").getAttribute("x") + 5; if (o < 0.9) faint++; if (o > 0.02 && n !== 208 && right !== (n > 208)) out.add(l.textContent + " " + o); } }
      return [faint > 5, [...out].join()].join("|"); });
    eq(stray, "true|", "a number is never on the wrong side, even fading"); await v.done("dragged across");
    await t.done("label side");
  },
  async "labels never collide, from the 0.1st to the 99.9th percentile"() {
    const t = await open(), p = t.page; await p.goto(URL_);
    const out = await p.evaluate(async () => {
      const bad = [], T = RankTests, E = BodymathRank; let n = 0;
      for (const test of T.TESTS) {
        const refs = E.load(await (await fetch("data/" + test.id + ".json")).json());
        for (const ref of Object.values(refs)) { if (!ref.d.default) continue;
          for (const units of ["imperial", "metric"]) for (const q of [0.1, 1, 5, 20, 40, 60, 80, 90, 93, 95, 97, 98, 99, 99.5, 99.9]) {
            const unit = T.unitOf(test, units), g = T.limits(ref, unit), st = T.stepOf(test, unit), you = Math.max(g[0], Math.min(g[1], Math.round(E.convert(ref.rankToScore(q), ref.unit, unit) / st) * st));
            let ax = T.axis(test, ref, unit, [you]); const w1 = T.round(ax.value(ax.at(you) + 0.08), 1);
            for (const what of [w1, T.round(ax.value(0.2), 1), T.round(ax.value(0.8), 1), T.round(ax.value(0.95), 1), ax.hi, Math.max(g[0], ax.lo)]) { if (test.kind === "reps" && what !== Math.round(what)) continue;
              ax = T.axis(test, ref, unit, [you, what]);
              for (const width of [254, 324]) {
                const m = RankChart.plan({ ref, ax, unitToStored: (v) => E.convert(v, unit, ref.unit), you, what, whatText: T.full(test, what, unit) }, width), w = m.what, a = w.box.a, len = w.box.b - a; n++;
                const id = [ref.id, unit, q, w.text, width].join(" ");
                if (a < 0 || a + len > width) bad.push("clipped " + id);
                if (w.textY > 24 && a < m.you.x + 2 && a + len > m.you.x - 2) bad.push("on YOU's line " + id);
                if (w.textY < 24 + 7 && a < m.you.label + 13 && a + len > m.you.label - 13) bad.push("on the word YOU " + id);
              } } } } }
      return { n, bad };
    });
    eq(out.bad.length + " of " + (out.n > 5000), "0 of true", `${out.n} label placements: ` + out.bad.slice(0, 6).join(" | ")); await t.done("labels");
  },
  async "a new result draws itself once; edits, the slider, Back or Forward and resizing don't"() {
    const sample = () => { window.film = []; const go = () => { const l = document.querySelector("#rk-chart .rk-line"), th = document.getElementById("rk-score-u"); if (l && th && document.body.dataset.view === "results") { const b = th.getBoundingClientRect(), sq = document.querySelector("#rk-chart .rk-sq"), y = l.getAttribute("d").match(/[\d.]+(?=L|$)/g).map(Number); film.push({ live: l.hasAttribute("opacity"), th: +getComputedStyle(th).opacity, word: document.getElementById("rk-score").value + document.querySelector(".rk-num").textContent, at: [b.left.toFixed(2), (b.top - document.querySelector(".rk-card").getBoundingClientRect().top).toFixed(2), b.width.toFixed(2), getComputedStyle(th).transform].join(), x: +sq.getAttribute("x"), peak: Math.min(...y), fill: +document.querySelector("#rk-chart .rk-side0").getAttribute("width"), cap: +getComputedStyle(document.getElementById("rk-cap")).opacity }); } if (film.length < 400) requestAnimationFrame(go); }; requestAnimationFrame(go); };
    const t = await open({ context: { reducedMotion: "no-preference" }, init: () => { window.frames_ = []; new MutationObserver((l) => { const m = l.find((x) => x.attributeName === "opacity" && x.target.classList.contains("rk-line")); if (m) frames_.push(1); }).observe(document, { subtree: true, attributes: true, attributeFilter: ["opacity"] }); } }), p = t.page; await t.ctx.addInitScript(sample);
    const quiet = async (what) => { await p.waitForTimeout(350); eq(await p.evaluate(() => frames_.splice(0).length + document.querySelectorAll(".rk-roll").length), 0, "no replay on " + what); };
    const full = () => p.evaluate(() => ({ score: document.getElementById("rk-score").value, ink: getComputedStyle(document.getElementById("rk-score")).opacity, cap: getComputedStyle(document.getElementById("rk-cap")).opacity, th: getComputedStyle(document.getElementById("rk-score-u")).opacity, rolling: document.querySelectorAll(".rk-roll, .rk-rolling").length, marks: document.querySelectorAll(".rk-chart [opacity]:not(.rk-whatl)").length }));
    const done = (score) => JSON.stringify({ score, ink: "1", cap: "1", th: "1", rolling: 0, marks: 0 }), ended = () => p.waitForFunction(() => { const l = document.querySelector("#rk-chart .rk-line"); return l && !l.hasAttribute("opacity"); }, null, { timeout: 4000 });
    // one sample a frame, from the first one to the finished picture
    await t.bench(315); await ended(); await p.waitForTimeout(60); eq(JSON.stringify(await full()), done("315"), "ends on the finished picture");
    const film = (await p.evaluate(() => film)), run = film.filter((f) => f.live), up = (k) => run.every((f, i) => !i || f[k] >= run[i - 1][k] - 1e-6);
    ok(run.length > 12, "frames: " + run.length); eq([...new Set(film.map((f) => f.word))].join(), "315lb", "the page only ever holds the real number"); eq(new Set(film.map((f) => f.at)).size, 1, "the unit never moves");
    ok(run[0].th === 0 && up("th") && up("cap") && up("x") && up("fill"), "the unit, the line and YOU only go forward"); const base = await p.evaluate(() => +document.querySelector("#rk-chart .rk-line").getAttribute("d").match(/[\d.]+$/)[0]); ok(base - run[0].peak < 1 && base - film.at(-1).peak > 60, "the curve rises from its baseline, " + base + ": " + run[0].peak + " to " + film.at(-1).peak); ok(run.every((f) => Math.abs(f.fill - f.x - 5) < 0.02), "the bright side stays attached to YOU");
    await p.evaluate(() => frames_.splice(0)); await p.fill("#rk-score", "335"); await p.keyboard.press("Enter"); await quiet("an edit"); await p.focus("#rk-range"); await p.keyboard.press("ArrowRight"); await quiet("the slider"); await p.click("#rk-who button:last-child"); await quiet("the second tab"); await p.click("#rk-who button"); await p.setViewportSize({ width: 360, height: 800 }); await quiet("a resize");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.goBack(); await t.closed(); await quiet("closing the form"); await t.back(); await p.goForward().catch(() => {}); await p.click("[data-test=bench_press]").catch(() => {}); await t.results(); await quiet("coming back to it");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.fill("#value", "225"); await p.click("#rk-submit"); await t.results(); await p.fill("#rk-score", "600"); await p.keyboard.press("Enter"); eq(JSON.stringify(await full()), done("600"), "an edit during it goes straight to the end");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.fill("#value", "225"); await p.click("#rk-submit"); await t.closed(); await p.waitForSelector(".rk-roll", { state: "attached" }); await p.click("#rk-score"); eq(JSON.stringify(await full()), done("225"), "tapping the number while it rolls shows it, ready to edit");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.click("#rk-submit"); await t.closed(); await p.waitForTimeout(400); await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); await p.fill("#value", "230"); await p.click("#rk-submit"); await t.results(); await p.waitForSelector(".rk-roll", { state: "attached" }); await p.emulateMedia({ reducedMotion: "reduce" }); await p.waitForTimeout(80); eq((await full()).rolling, 0, "turning on reduced motion ends it"); await t.done("reveal");
  },
  async "nobody is ranked on a height they didn't set"() {
    const t = await open(), p = t.page, grey = () => p.evaluate(() => getComputedStyle(document.getElementById("height")).color === "rgb(117, 117, 117)");      // the browser's own placeholder grey, as in the other fields
    await t.start("height"); ok(await grey(), "grey like an example until it's theirs"); await p.click("#sex [data-value=m]"); ok(await grey(), "choosing male doesn't set it"); ok(/not set yet/.test(await p.getAttribute("#height", "aria-valuetext")), "and it is said");
    await p.click("#rk-submit"); eq(await t.error(), "Set your height. If 5'9\" is right, tap it.", "asked for"); eq(await t.view(), "entry", "no result"); eq(await p.getAttribute("#height", "aria-invalid"), "true", "marked"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-hstep")).borderTopWidth), "2px", "the bar is outlined like any field");
    await p.click("#height"); eq([await t.error(), await grey(), await t.text("#height"), await p.getAttribute("#height", "aria-valuetext")].join("|"), "|false|5'9\"|5 feet 9 inches", "a tap says yes"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "5'9\"", "ranked");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); ok(!await grey(), "still theirs on the way back"); await t.done("height set");
    const u = await open(), q = u.page; await u.start("ffmi"); await q.fill("#value", "180"); await q.click("#sex [data-value=f]"); await q.click("#rk-submit"); eq(await u.error(), "Set your height and body fat. If 5'4\" or 28% is right, tap it.", "Muscle Mass asks too, for both at once"); await q.focus("#height"); await q.keyboard.press("Enter"); eq(await u.error(), "Set your body fat. If 28% is right, tap it.", "Enter says yes, and body fat is left"); await q.click("label[for=bf]"); await q.click("#rk-submit"); await u.results(); await u.done("height ffmi");
    const v = await open(), w = v.page; await v.start("height"); await w.click("#sex [data-value=m]"); await w.click(pick("units", "metric")); await w.click("#rk-submit"); eq(await v.error(), "Set your height. If 175 cm is right, tap it.", "in cm"); await w.click(".rk-hb[data-dir='1']"); eq(await v.error(), "", "+ sets it"); await w.click("#rk-submit"); await v.results(); eq(await w.inputValue("#rk-score"), "176", "one up"); await v.done("height cm");
  },
  async "Muscle Mass asks for everything still missing at once"() {
    const t = await open(), p = t.page, red = () => p.evaluate(() => [...document.querySelectorAll("#rk-entry .field-invalid")].map((f) => f.dataset.field).join() + "|" + [...document.querySelectorAll("#rk-entry [aria-invalid=true]")].map((f) => f.id).join() + "|" + [...document.querySelectorAll('#rk-entry [aria-describedby~="rk-error"]')].map((f) => f.id).join());
    const press = () => p.click("#rk-submit"), step = () => p.click(".rk-hb[data-dir='1']");
    await t.start("ffmi"); await p.click("#sex [data-value=m]"); await press(); eq(await t.error(), "Enter your weight, then set your height and body fat.", "all three"); eq(await red(), "value,height,bf|value,height,bf|value,height,bf", "all three marked and tied to the note");
    await p.fill("#value", "180"); eq(await t.error(), "Set your height and body fat. If 5'9\" or 20% is right, tap it.", "a weight, and two are left"); eq(await red(), "height,bf|height,bf|height,bf", "and marked");
    await p.click("#sex [data-value=f]"); eq(await t.error(), "Set your height and body fat. If 5'4\" or 28% is right, tap it.", "it names what is on screen"); await p.click("#sex [data-value=m]");
    const top = () => p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop), was = await top(); await step(); eq(await t.error(), "Set your body fat. If 20% is right, tap it.", "one left"); eq(await red(), "bf|bf|bf", "only it is marked"); await step(); eq(await t.text("#height"), "5'11\"", "+ goes on"); eq(await t.error(), "Set your body fat. If 20% is right, tap it.", "and the note stays"); eq(await top(), was, "nothing scrolls under their finger");
    await p.click("label[for=bf]"); eq([await t.error(), await red()].join(), ",||", "all there: no note, nothing marked"); await press(); await t.results(); await t.done("asked once");
    const u = await open(), q = u.page; await u.start("ffmi"); await q.click("#sex [data-value=m]"); await q.click("#height"); await q.click("#rk-submit"); eq(await u.error(), "Enter your weight, then set your body fat.", "weight and body fat"); await q.click(".bf-guide summary"); await q.click('.bf-card[data-val="15"]'); eq(await u.error(), "Enter your weight.", "a picture counts"); await u.back(); await u.start("height"); eq(await u.error(), "", "another test doesn't ask for it"); await u.done("asked for two");
    for (const how of ["reduce", "no-preference"]) { const v = await open({ context: { viewport: { width: 390, height: 600 }, reducedMotion: how } }), w = v.page; await v.start("ffmi"); await w.click("#sex [data-value=m]"); await w.fill("#value", "180"); await w.waitForTimeout(500); await w.click("#rk-submit"); await w.waitForTimeout(700);
      eq(await w.evaluate(() => { const a = document.querySelector("#rk-entry .rk-bottom-body").getBoundingClientRect(); return [".rk-hstep", "label[for=bf]", "#bf"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= a.top - 1 && r.bottom <= a.bottom + 1; }).join(); }), "true,true,true", "both are in view over the note on a short screen, " + how); await v.done("asked, short screen " + how); }
  },
  async "body fat pictures take the room a note left"() {      // on a desktop six of the nine showed, over an empty gap (Dec 2026)
    for (const how of ["reduce", "no-preference"]) for (const answered of [true, false]) {
      const t = await open({ context: { viewport: { width: 1280, height: 900 }, reducedMotion: how } }), p = t.page, at = how + (answered ? ", answered" : ", one left");
      await t.start("ffmi"); await p.waitForTimeout(500); await p.click("#sex [data-value=m]"); await p.fill("#value", "180"); await p.click("#rk-submit"); await p.waitForTimeout(400); await p.click("#height"); if (answered) await p.click("label[for=bf]"); await p.waitForTimeout(100);
      eq(!!await t.error(), !answered, at + ": the note");
      const tops = await p.evaluate(() => new Promise((done) => { const x = document.querySelector("#rk-entry .rk-x"), out = [x.getBoundingClientRect().top]; document.querySelector(".bf-guide summary").click(); (function go() { out.push(x.getBoundingClientRect().top); if (out.length < 45) requestAnimationFrame(go); else done(out); })(); }));
      ok(tops.every((y, i) => !i || y <= tops[i - 1] + 1), at + ": the form only grows, it never drops first: " + tops.slice(0, 6).map(Math.round)); await p.waitForTimeout(500);
      eq(await p.evaluate(() => { const a = document.querySelector("#rk-entry .rk-bottom-body").getBoundingClientRect(); return [...document.querySelectorAll(".bf-card")].filter((c) => c.offsetHeight && c.getBoundingClientRect().top >= a.top && c.querySelector(".r").getBoundingClientRect().bottom <= a.bottom).length; }), 9, at + ": all nine are on screen"); await t.done("pictures after a note, " + at);
    }
  },
  async "closing the body fat pictures brings the form back with them"() {      // a blank panel, then a 400px jump at the end (Dec 2026)
    for (const [width, height] of [[390, 844], [1280, 900]]) {
      const t = await open({ context: { viewport: { width, height }, reducedMotion: "no-preference" } }), p = t.page; await t.start("ffmi"); await p.waitForTimeout(500); await p.click("#sex [data-value=m]");
      await p.click("#rk-entry .bf-guide summary"); await p.waitForTimeout(900); ok(await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop) > 100, width + ": the form has moved up to show them");
      const gap = await p.evaluate(() => new Promise((done) => { const a = document.querySelector("#rk-entry .rk-bottom-body"), g = document.querySelector("#rk-entry .bf-guide"), out = [], t0 = performance.now(); g.querySelector("summary").click(); (function go() { out.push(Math.round(a.getBoundingClientRect().bottom - g.getBoundingClientRect().bottom)); if (performance.now() - t0 < 600) requestAnimationFrame(go); else done(out); })(); }));
      ok(Math.max(...gap) <= gap[gap.length - 1] + 2, width + ": nothing blank opens under the button on the way: " + Math.max(...gap) + ", at rest " + gap[gap.length - 1]); eq(await p.evaluate(() => document.querySelector(".bf-guide").open), false, width + ": and it is shut"); await t.done("closing the pictures at " + width);
    }
  },
  async "a refresh brings the results back, a link starts fresh"() {      // it wiped them (Dec 2026)
    const t = await open(), p = t.page, look = () => p.evaluate(() => { const tiles = [...document.querySelectorAll("#rk-tests .rk-test")].map((b) => b.textContent.trim()).join(), cat = document.querySelector(".rk-tabs [aria-selected=true]").id, view = document.body.dataset.view; return view === "home" ? { view, tiles, cat } : { view, tiles, cat, h: document.getElementById("rk-result-h").textContent, score: document.getElementById("rk-score").value, what: document.getElementById("rk-what").value, slider: (+document.getElementById("rk-range").value).toFixed(4), cap: document.getElementById("rk-cap").textContent, pct: document.getElementById("rk-pct").textContent, who: document.querySelector("#rk-who [aria-pressed=true]").textContent, rows: document.getElementById("rk-rows").textContent, axis: [...document.querySelectorAll("#rk-chart text")].map((x) => x.textContent).join() }; });
    const same = async (m) => { const was = JSON.stringify(await look()); await p.reload(); await p.waitForFunction(() => !document.documentElement.classList.contains("loading") && !document.body.classList.contains("rk-wait")); await p.waitForTimeout(300); eq(JSON.stringify(await look()), was, m); };
    await t.start("run_5k"); await p.fill("#t-m", "26"); await p.fill("#t-s", "00"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    await t.start("ffmi"); await p.fill("#value", "150"); await p.click("#height"); await p.click("label[for=bf]"); if (await p.evaluate(() => document.querySelector("#bf").closest(".field").querySelector(".is-unset"))) await p.focus("#bf"); await p.keyboard.press("ArrowRight"); await p.click("#rk-submit"); await t.results();
    await t.start("squat"); await p.fill("#value", "185"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); await same("squat, as it was");
    await p.click("#rk-who [data-among='']"); await p.focus("#rk-range"); for (let i = 0; i < 6; i++) await p.keyboard.press("ArrowRight"); await same("with the group and the What If they had");
    await p.fill("#rk-score", "230"); await p.keyboard.press("Tab"); await same("and a result they changed");
    await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); eq([await p.inputValue("#value"), await p.inputValue("#reps"), await p.getAttribute("#sex [data-value=f]", "aria-pressed")].join(), "230,1,true", "Change my details opens on its answers"); await p.click("#sex [data-value=m]"); await p.reload(); await p.waitForTimeout(700); eq(await t.view(), "results", "a refresh with the form open is back on the result"); ok(/women/i.test((await look()).cap), "without the change that was never sent: " + (await look()).cap);
    await t.pick("ffmi"); await t.results(); await same("Muscle Mass"); await t.pick("run_5k"); await t.results(); await same("5K, the runners");
    await t.back(); await same("all tests, each with its result"); await t.pick("squat"); await t.results(); eq((await look()).score, "230", "one tap shows it");
    eq(await p.evaluate(() => location.href + JSON.stringify(history.state) + JSON.stringify(localStorage)).then((x) => /230|185|150/.test(x)), false, "no number of theirs in the address, the history or what outlives the tab");
    await p.goto(BASE + "/"); await p.goBack(); await p.waitForTimeout(900); eq([await t.view(), (await look()).score].join(), "results,230", "Back from another page too");
    await p.evaluate(() => { sessionStorage.clear(); Object.defineProperty(document, "hidden", { value: true }); document.dispatchEvent(new Event("visibilitychange")); }); ok(await p.evaluate(() => (sessionStorage.getItem("bm.answers:" + location.pathname) || "").includes("230")), "put away as soon as the phone hides the page");
    await p.goto(BASE + "/"); await p.goto(URL_); await p.waitForTimeout(500); eq([await t.view(), /230/.test((await look()).tiles)].join(), "home,false", "a link starts fresh"); await t.done("a refresh");
    for (const lost of [false, true]) {      // slow data: nothing of the tool's home on the way. No data at all: the tool's home
      const u = await open(), q = u.page; await u.bench(225); await q.route("**/data/*.json", async (r) => { await new Promise((f) => setTimeout(f, 900)); return lost ? r.abort() : r.continue(); });
      await q.addInitScript(() => { window.__home = 0; (function go() { const h = document.getElementById("rk-hero"), x = document.documentElement; if (h && document.body.dataset.view === "home" && !x.classList.contains("loading") && getComputedStyle(h).visibility === "visible") window.__home++; requestAnimationFrame(go); })(); });
      await q.reload(); await q.waitForTimeout(2200); eq([await u.view(), await q.evaluate(() => window.__home > 0), await q.evaluate(() => getComputedStyle(document.getElementById("rk-picker")).visibility)].join(), lost ? "home,true,visible" : "results,false,visible", lost ? "no data" : "slow data"); await u.done("a refresh, " + (lost ? "no data" : "slow data"));
    }
  },
  async "the opening graph is theirs once they have a result, on a phone"() { await theirs(390); },
  async "the opening graph is theirs once they have a result, on a small phone"() { await theirs(320); },
  async "their own opening graph stands still"() {
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(225); await p.waitForTimeout(1600); await t.back(); const d = () => p.getAttribute("#rk-demo .rk-line", "d"), was = await d(); await p.waitForTimeout(700); eq(await d(), was, "it stands still: its reveal was on the result");
    await p.addInitScript(() => { window.__d = new Set(); (function go() { const n = document.querySelector("#rk-demo .rk-line"); if (n && !document.documentElement.classList.contains("loading") && !document.body.classList.contains("rk-wait")) window.__d.add(n.getAttribute("d") + document.querySelector("#rk-demo .rk-demo-l").textContent + document.getElementById("rk-lede").textContent); requestAnimationFrame(go); })(); }); await p.reload(); await p.waitForTimeout(1800); eq(await p.evaluate(() => window.__d.size), 1, "one picture after a refresh, never the example first"); await t.done("still");
  },
  async "Change my details is easy to reach"() {      // it sat at the bottom edge of a phone, under four other things (Dec 2026)
    for (const [width, height] of [[390, 844], [320, 640], [1280, 900]]) {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page; await t.bench(225); await p.evaluate(() => scrollTo(0, 0)); await p.waitForFunction(() => !document.body.classList.contains("rk-hush"));
      const [back, change, share, method] = await p.evaluate(() => ["rk-back", "rk-change", "rk-share", "rk-method"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, m: (r.top + r.bottom) / 2, lines: document.getElementById(id).lastElementChild ? document.getElementById(id).lastElementChild.getClientRects().length : 1 }; }));
      ok(Math.abs(back.m - change.m) < 1 && back.r + 20 <= change.l && back.lines === 1 && change.lines === 1, width + ": beside Back to all tests, one line each"); ok(change.t >= share.b && change.b <= method.m, width + ": right under Share"); ok(Math.abs(change.r - method.r) < 1.5, width + ": in line with the row below"); if (width === 390) ok(change.b < 844 - 40, "clear of the bottom of a phone: " + change.b);      // 40, not 60: the graph is 40px taller for good (Tony, 28 Dec 2026)
      for (const y of [change.m - 20, change.m + 9]) eq(await p.evaluate(([x, y]) => { scrollTo(0, 0); const e = document.elementFromPoint(x, y); return e && e.closest("button") && e.closest("button").id; }, [(change.l + change.r) / 2, y]), y < height ? "rk-change" : null, width + ": a finger hits it");
      await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); eq([await p.inputValue("#value"), await p.inputValue("#reps")].join(), "225,1", "and opens on their answers"); await t.done("Change my details at " + width);
    }
  },
  // ---------- the weight ruler and rep stepper (rank-lift.js; Tony's 01D-C, Dec 2026) ----------
  async "ruler: drag, flick, tap a mark, hold a button, by finger"() {
    const { t, p, say, at, touch, swipe, tap, wait } = await ruler("bench_press", { motion: true }); eq(await say(), "185 lb, not set yet | 5 reps, not set yet", "suggestions, not answers"); eq(await p.inputValue("#value") + await p.inputValue("#reps"), "", "and nothing recorded");
    await swipe("weight", -57, 24); eq(await say(), "205 lb | 5 reps", "slow drag left: four marks up, and the 5 beside it counts"); await swipe("weight", 28.4, 16); eq(await say(), "195 lb | 5 reps", "right: down");
    await swipe("weight", -70, 4, 8); const far = parseFloat(await p.inputValue("#value")); ok(far >= 235 && far <= 310 && far % 5 === 0, "a flick carries on, a little way: " + far); await wait(500); eq(await p.evaluate(() => [...document.querySelectorAll("#rk-lift line")].some((l) => Math.abs(+l.getAttribute("x1") - 200) < 0.01)), true, "and lands on a mark");
    const z = await at("weight"); await tap(z.x + z.width / 2 + 5 * 14.16, z.y + 20); await wait(250); eq(parseFloat(await p.inputValue("#value")), far + 25, "a tap on a mark goes to it"); const now = await p.inputValue("#value"); await tap(z.x + z.width / 2 + 1, z.y + 20); eq(await p.inputValue("#value"), now, "a tap on the marker changes nothing");
    const plus = await at("w+"), minus = await at("r-"), c = (b) => [b.x + b.width / 2, b.y + b.height / 2];
    for (let i = 0; i < 6; i++) await tap(...c(plus)); eq(parseFloat(await p.inputValue("#value")), +now + 30, "six quick taps, six steps");
    await touch("touchStart", ...c(plus)); await wait(900); const held = parseFloat(await p.inputValue("#value")); ok(held >= +now + 45 && held <= +now + 70, "holding keeps going: " + held); await touch("touchMove", 40, 300); await touch("touchEnd"); const let_ = await p.inputValue("#value"); await wait(400); eq(await p.inputValue("#value"), let_, "let go outside the button: it stops");
    for (let i = 0; i < 9; i++) await tap(...c(minus)); eq(await p.inputValue("#reps"), "1", "down to 1 rep, and no further"); eq(await p.getAttribute("#rk-lift [data-part='r-']", "aria-disabled"), "true", "dimmed"); await touch("touchStart", ...c(await at("r+"))); await wait(2600); await touch("touchEnd"); eq(await p.inputValue("#reps"), "12", "held to 12, and it never wraps"); eq(await p.getAttribute("#rk-lift [data-part='r+']", "aria-disabled"), "true", "dimmed"); eq(await p.inputValue("#value"), let_, "the weight never moved");
    await swipe("reps", 90, 12); eq(await p.inputValue("#reps"), "10", "the rep number drags too"); eq(await p.evaluate(() => document.activeElement.matches("input")), false, "no keyboard, ever"); await t.done("ruler by finger");
  },
  async "ruler: a scroll is never a change, and the form still scrolls"() {
    const { t, p, say, at, touch, wait } = await ruler("deadlift", { width: 390, height: 430 }), top = () => p.evaluate(() => document.querySelector(".rk-bottom-body").scrollTop);
    await p.evaluate(() => { document.querySelector(".rk-bottom-body").scrollTop = 0; }); ok(await p.evaluate(() => { const b = document.querySelector(".rk-bottom-body"); return b.scrollHeight > b.clientHeight + 40; }), "a form taller than its room");
    for (const id of ["w+", "weight", "number"]) {
      await p.evaluate(() => { document.querySelector(".rk-bottom-body").scrollTop = 0; }); await wait(60); const b = await at(id), x = b.x + b.width / 2, y = Math.min(b.y + b.height / 2, 340); const t0 = Date.now() / 1000; await touch("touchStart", x, y, t0); for (let i = 1; i <= 12; i++) await touch("touchMove", x + i / 3, y - i * 8, t0 + i * 0.016); await touch("touchEnd", 0, 0, t0 + 0.2); await wait(150);
      ok(await top() > 20, id + ": the form scrolled, " + await top()); eq(await say(), "315 lb, not set yet | 5 reps, not set yet", id + ": and nothing was chosen"); }
    // a slow phone hears of the scroll a second late, after the button has started repeating
    await p.evaluate(() => { document.querySelector(".rk-bottom-body").scrollTop = 0; }); await wait(60); const b = await at("w+"), x = b.x + b.width / 2, y = Math.min(b.y + b.height / 2, 340), t0 = Date.now() / 1000; await touch("touchStart", x, y, t0); await wait(1300); ok(parseFloat(await p.inputValue("#value")) > 330, "it had been counting"); for (let i = 1; i <= 12; i++) await touch("touchMove", x, y - i * 8, t0 + i * 0.016); await touch("touchEnd", 0, 0, t0 + 0.2); await wait(150); eq(await say(), "315 lb, not set yet | 5 reps, not set yet", "still a scroll, however late the page hears of it");
    await p.evaluate(() => { document.querySelector(".rk-bottom-body").scrollTop = 0; }); await wait(60); await touch("touchStart", x, y); await wait(1300); for (let i = 1; i <= 12; i++) await touch("touchMove", x, y - i * 8); await touch("touchEnd"); await wait(150); ok(parseFloat(await p.inputValue("#value")) > 330, "a real hold that ends in a drift is kept");
    await t.done("ruler and scrolling");
  },
  async "ruler: an odd weight is kept, whatever the unit, until it is moved"() {
    const { t, p, say } = await ruler("squat"); await p.click("#sex [data-value=f]"); eq(await say(), "135 lb, not set yet | 5 reps, not set yet", "a suggestion follows the sex picked"); await p.click(pick("units", "metric")); eq(await say(), "60 kg, not set yet | 5 reps, not set yet", "and the unit");
    await p.fill("#value", "101.25"); await p.fill("#reps", "3"); await p.click("#rk-submit"); await t.results(); const est = await p.inputValue("#rk-score"); eq(est, "107", "101.25 kg x 3"); await p.focus("#rk-range"); await p.keyboard.press("End");
    await p.click("#rk-change"); eq(await say(), "101.25 kg | 3 reps", "the set they lifted, not the max or the What If"); for (let i = 0; i < 5; i++) { await p.click(pick("units", "imperial")); eq(await say(), "223.2 lb | 3 reps", "in lb"); await p.click(pick("units", "metric")); } eq(await say(), "101.25 kg | 3 reps", "ten switches later, unchanged");
    await p.click("#rk-lift [data-part='r+']"); eq(await say(), "101.25 kg | 4 reps", "more reps, same weight"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "110", "101.25 kg x 4");
    await p.click("#rk-change"); await p.click("#rk-lift [data-part='w+']"); eq(await say(), "102.5 kg | 4 reps", "+ goes to the next mark"); await p.keyboard.press("Escape"); await t.closed(); await p.click("#rk-change"); eq(await say(), "101.25 kg | 4 reps", "Escape: as submitted"); await p.click("#rk-lift [data-part='w-']"); eq(await say(), "100 kg | 4 reps", "- to the one before"); await p.click("#rk-entry .rk-x"); await t.closed(); eq(await p.evaluate(() => document.activeElement.id), "rk-change", "focus back where it was"); eq(await p.inputValue("#rk-score"), "110", "and the result as it was"); await t.done("odd weights");
  },
  async "ruler: a set never leaks into another lift, and closing the form forgets it"() {
    const { t, p, say } = await ruler("bench_press"); await p.fill("#value", "225"); await p.fill("#reps", "8"); await p.keyboard.press("Escape"); await t.closed(); await t.pick("bench_press"); eq(await say(), "185 lb, not set yet | 5 reps, not set yet", "closed without an answer: forgotten"); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "who they are isn't");
    await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "253", "225 x 5"); await t.pick("deadlift"); await p.waitForSelector("#rk-entry[open]"); eq(await say(), "315 lb, not set yet | 5 reps, not set yet", "deadlift has its own"); await p.fill("#value", "405"); await p.fill("#reps", "1"); await p.click("#rk-submit"); await p.waitForFunction(() => /^Deadlift/.test(document.getElementById("rk-result-h").textContent)); await t.results(); eq(await p.inputValue("#rk-score"), "405", "405 x 1");
    await t.pick("bench_press"); await p.waitForFunction(() => /^Bench/.test(document.getElementById("rk-result-h").textContent)); await p.waitForTimeout(100); await p.click("#rk-change"); eq(await say(), "225 lb | 5 reps", "bench as submitted"); await p.click("#rk-entry .rk-x"); await t.closed(); await p.reload(); await t.results(); await p.click("#rk-change"); eq(await say(), "225 lb | 5 reps", "after a refresh too"); await t.done("no leaks");
  },
  async "ruler: the ends, by keyboard, and what a screen reader hears"() {
    const { t, p, say } = await ruler("bench_press"), W = "#rk-lift [data-part=weight]", R = "#rk-lift [data-part=reps]", v = (n) => p.getAttribute(W, n);
    await p.press(W, "End"); eq(await say(), "785 lb | 5 reps", "the record"); eq(await p.getAttribute("#rk-lift [data-part='w+']", "aria-disabled"), "true", "+ is off"); await p.press(W, "ArrowRight"); eq(await p.inputValue("#value"), "785", "no further"); await p.press(W, "Home"); eq([await p.inputValue("#value"), await v("aria-valuemin"), await v("aria-valuemax"), await v("aria-valuenow")].join(), "10,10,785,10", "the lightest"); await p.press(W, "PageUp"); await p.press(W, "ArrowUp"); await p.press(W, "ArrowLeft"); eq(await p.inputValue("#value"), "35", "keys"); await p.click(pick("units", "metric")); await p.press(W, "End"); eq(await p.inputValue("#value"), "355", "355 kg"); await p.press(W, "Home"); eq(await p.inputValue("#value"), "2.5", "2.5 kg"); await p.click(pick("units", "imperial"));
    await p.press(R, "End"); await p.press(R, "ArrowUp"); eq(await p.inputValue("#reps"), "12", "12 reps at most"); await p.press(R, "Home"); await p.press(R, "ArrowDown"); eq(await p.inputValue("#reps"), "1", "1 at least");
    await p.focus("#rk-lift [data-part='w-']"); const order = []; for (let i = 0; i < 7; i++) { order.push(await p.evaluate(() => document.activeElement.dataset.part)); await p.keyboard.press("Tab"); } eq(order.join(" "), "w- number weight w+ r- reps r+", "tab order"); eq(await p.evaluate(() => document.activeElement.id), "rk-submit", "then the button"); ok(await p.evaluate(() => [...document.querySelectorAll("#rk-lift button")].every((b) => b.type === "button")), "none of them submits");
    await p.focus("#rk-lift [data-part='w+']"); await p.keyboard.press("Enter"); await p.keyboard.press("Space"); eq(parseFloat(await p.inputValue("#value")) % 5, 0, "Enter and Space step"); eq(await t.view(), "entry", "and don't submit"); eq(await p.$$eval("#rk-lift [data-part]", (l) => l.map((n) => n.getAttribute("aria-label")).join("|")), "Decrease weight|Type an exact weight|Weight lifted|Increase weight|Decrease reps|Reps|Increase reps", "names"); await t.done("ruler by keyboard");
  },
  async "ruler: sent once, with the final number, even while it is still moving"() {
    const { t, p, swipe, at, touch, wait } = await ruler("bench_press", { motion: true }); await p.press("#rk-lift [data-part=reps]", "Home"); await p.evaluate(() => { window.sent = 0; document.getElementById("form").addEventListener("submit", () => window.sent++); });
    await swipe("weight", -80, 4, 8); const v = await p.inputValue("#value"); await p.evaluate(() => { const l = [...document.querySelectorAll("#rk-lift line")].some((x) => Math.abs(+x.getAttribute("x1") - 200) < 0.01); window.moving = !l; document.getElementById("rk-submit").click(); }); ok(await p.evaluate(() => window.moving), "the ruler was still gliding"); await t.results(); eq([await p.inputValue("#rk-score"), await p.evaluate(() => window.sent)].join(), v + ",1", "the number it was heading for, once");
    // a button still held when the form closes lets go
    await wait(800); await p.click("#rk-change"); await wait(700); const b = await at("w+"); await touch("touchStart", b.x + 20, b.y + 20); await wait(500); await p.evaluate(() => history.back()); await t.closed(); await touch("touchEnd"); await p.evaluate(() => { window.w = document.getElementById("value").value; }); await wait(400); eq(await p.evaluate(() => document.getElementById("value").value === window.w), true, "nothing keeps counting behind a closed form"); eq(await p.inputValue("#rk-score"), v, "and the result is untouched"); await t.done("mid-snap");
  },
  // Two first-time visitors set a weight, left the 5 they had done, and were told to enter their reps (Dec 2026)
  async "ruler: the reps beside a weight count with it, and one note asks for all that's missing"() {
    const { t, p, say, at, swipe, tap, wait } = await ruler("bench_press"), nb = "\u00a0", go = async () => { await p.click("#rk-submit"); await wait(350); return t.error(); }, high = () => p.$eval("#rk-lift", (e) => Math.round(e.getBoundingClientRect().top)), who = (x) => p.click(`#sex [data-value=${x}]`);
    const fresh = async () => { await p.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await p.goto("about:blank"); await p.goto(URL_); await t.pick("bench_press"); await p.waitForSelector("#rk-entry[open]"); await wait(700); };
    await fresh(); eq(await go(), "Choose male or female, then enter the weight you lifted and your reps.", "nothing touched: all three, once"); eq(await p.$$eval("#rk-entry .field-invalid", (l) => l.length), 2, "sex and the panel are both marked"); const y0 = await high();
    await who("m"); eq(await t.error(), `Enter the weight and reps. If 185${nb}lb for 5${nb}reps is right, tap the weight.`, "it shortens"); await who("f"); eq(await t.error(), `Enter the weight and reps. If 95${nb}lb for 5${nb}reps is right, tap the weight.`, "and names the number on the screen"); await who("m"); eq(await say(), "185 lb, not set yet | 5 reps, not set yet", "choosing male sets neither"); await p.click("#rk-lift [data-part=number]"); eq([await say(), await t.error() || ""].join(), "185 lb | 5 reps,", "one tap on the weight takes both"); eq(await high(), y0, "and nothing moved"); await go(); await t.results(); eq(await p.inputValue("#rk-score"), "208", "185 x 5");
    await fresh(); await who("m"); await p.click(pick("units", "metric")); eq(await go(), `Enter the weight and reps. If 85.0${nb}kg for 5${nb}reps is right, tap the weight.`, "in kg, as the number on the screen is written");
    await fresh(); await swipe("weight", -57, 24); eq(await go(), "Choose male or female.", "a weight, no sex"); await who("m"); eq(await t.error() || "", "", "answered"); await go(); await t.results(); eq(await p.inputValue("#rk-score"), "231", "205 x 5, first try");
    await fresh(); await p.click("#rk-lift [data-part='r-']"); eq(await say(), "185 lb, not set yet | 4 reps", "reps don't bring a weight"); eq(await go(), "Choose male or female, then enter the weight you lifted.", "reps first"); await who("m"); eq(await t.error(), `Enter the weight you lifted. If 185${nb}lb is right, tap it.`, "what's left"); await p.click("#rk-lift [data-part='w+']"); eq(await say(), "190 lb | 4 reps", "reps they had set are kept"); await go(); await t.results(); eq(await t.text("#rk-unit"), "Bench Press \u00b7 Est 1RM", "a result"); await t.done("reps with the weight");
  },
  // ---------- how the ruler feels: digits that roll, a tick a mark, a let-go that coasts (Tony, 28 Dec 2026) ----------
  async "the example's TOP 11% ends where its hill does, on the smallest phone too"() {      // 3px from the card's edge at 320 (Dec 2026)
    for (const width of [320, 360, 390]) { const t = await open({ context: { viewport: { width, height: 700 } } }), p = t.page; await p.goto(URL_); await p.waitForSelector("#rk-demo .rk-whatl text"); const [end, edge] = await p.evaluate(() => [document.querySelector("#rk-demo .rk-whatl text").getBoundingClientRect().right, document.getElementById("rk-demo").getBoundingClientRect().right]); ok(end <= edge - 16, width + ": " + end + " of " + edge); await t.done("example at " + width); }
  },
  async "ruler: digits roll one by one, in step with the ruler, and the unit never moves"() {
    for (const [unit, step, first] of [["imperial", 5, "85"], ["metric", 2.5, "95"]]) {
      const { t, p, at, touch, wait } = await ruler("bench_press", { motion: true }); await p.click(pick("units", unit)); await p.fill("#value", first); await wait(300);
      await p.evaluate((step) => {
        window.film = []; const svg = document.querySelector("#rk-lift > svg"), num = (n, a) => +n.getAttribute(a);
        (function look() {
          const mark = [...svg.firstChild.querySelectorAll("text")].find((x) => x.getAttribute("font-size") === "19"), wheels = [...svg.lastChild.querySelectorAll("svg")], unit = svg.lastChild.lastChild;
          film.push({ at: +mark.textContent - (num(mark, "x") - 200) / 16 * step, unit: num(unit, "x") + unit.textContent, xs: wheels.map((w) => w.getAttribute("x")).join(), hidden: wheels.every((w) => getComputedStyle(w).overflow === "hidden"),
            wheels: wheels.map((w) => [...w.children].map((n) => [n.textContent.trim(), +n.getAttribute("transform").match(/ (-?[\d.e-]+)\)/)[1] / num(w, "height")])) }); window.looking = requestAnimationFrame(look);
        })();
      }, step);
      const z = await at("weight"), X = z.x + z.width / 2, Y = z.y + z.height / 2, line = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * (i + 1) / n), go = async (path, gap) => { await touch("touchStart", path[0], Y); for (const x of path) { await touch("touchMove", x, Y); await wait(gap); } await touch("touchEnd"); await wait(650); };
      // the number a wheel says: what shows most of itself. Settled, it is exactly the form's
      const reel = async () => { const f = await p.evaluate(() => { const f = film; film = []; return f; }); return f.map((x) => ({ ...x, says: parseFloat(x.wheels.map((w) => w.reduce((a, b) => (Math.abs(b[1]) < Math.abs(a[1]) ? b : a))[0]).join("")) })); };
      const check = async (name) => {
        const f = await reel(), end = f[f.length - 1]; eq(end.says, parseFloat(await p.inputValue("#value")), `${unit}, ${name}: ends on the form's number`); eq(end.wheels.every((w) => w[0][1] === 0), true, `${unit}, ${name}: square in its window`);
        eq([new Set(f.map((x) => x.unit)).size, new Set(f.map((x) => x.xs)).size, f.every((x) => x.hidden)].join(), "1,1,true", `${unit}, ${name}: the unit and every digit's place stand still`);
        return { f };
      };
      await go(line(X, X - 100, 60), 16); let { f } = await check("slowly over 100"); ok(f.some((x) => x.wheels[0][0][0] === "" && x.wheels[0][1][0] === "1" && x.wheels[0][1][1] > 0), unit + ": the 1 of 100 rolls up into its place"); ok(f[f.length - 1].says > 100, unit + ": past it");
      const rolls = (f) => f.flatMap((x) => x.wheels).filter((w) => w[0][1] !== 0 && w[1][0] !== "").length;
      ok(rolls(f) > 10, unit + ": it rolls, it doesn't switch: " + rolls(f));
      await go(line(X + 120, X - 120, 8), 8); ({ f } = await check("a fast swipe")); ok(f[f.length - 1].at > f[0].at + 14 * step, unit + ": and carries on"); let back = 0, over = 0; f.forEach((x, i) => { if (i && x.at < f[i - 1].at - 1e-6) back++; if (x.at > f[f.length - 1].at + 1e-6) over++; }); eq([back, over].join(), "0,0", unit + ": never past its mark and back");
      await go([...line(X, X - 70, 9), ...line(X - 70, X + 60, 12), ...line(X + 60, X, 7)], 16); await check("there and back");
      await go(line(X - 100, X + 130, 20), 12); await go(line(X - 100, X + 130, 20), 12); await check("down again");
      const b = await at("w+"), before = parseFloat(await p.inputValue("#value")); await reel(); await touch("touchStart", b.x + 20, b.y + 20); await wait(50); await touch("touchEnd"); await wait(350); ({ f } = await check("a press of +"));
      eq(f[f.length - 1].says, before + step, unit + ": one step"); f.forEach((x) => x.wheels.forEach((w, i) => { const a = f[0].wheels[i][0][0], z = f[f.length - 1].wheels[i][0][0]; if (a === z && w[0][1] !== 0) f.bad = true; })); ok(!f.bad, unit + ": only the digits that change move"); ok(f.some((x) => x.wheels.some((w) => w[0][1] < 0)) && f.every((x) => x.wheels.every((w) => w[0][1] <= 0 && w[1][1] >= 0)), unit + ": the old one leaves by the top"); const turning = f.filter((x) => x.wheels.some((w) => w[0][1] !== 0)).length; ok(turning >= 3 && turning <= 9, unit + ": in about a tenth of a second: " + turning + " frames");
      await p.evaluate(() => cancelAnimationFrame(window.looking)); await t.done("rolling, " + unit);
    }
  },
  async "ruler: a tick a mark, and never a buzz"() {
    const { t, p, at, touch, swipe, tap, wait } = await ruler("bench_press", { motion: true }), felt = async () => p.evaluate(() => { const b = buzz; buzz = []; return b; }), kinds = (l) => l.map((x) => x[1]).join(), gaps = (l) => Math.min(1e9, ...l.slice(1).map((x, i) => x[0] - l[i][0])), c = (b) => [b.x + b.width / 2, b.y + b.height / 2];
    eq(kinds(await felt()), "", "nothing until it is touched"); await p.fill("#value", "185"); eq(kinds(await felt()), "", "nor for a number put there");
    const slow = async (by, n) => { const [x, y] = c(await at("weight")); await touch("touchStart", x, y); for (let i = 1; i <= n; i++) { await touch("touchMove", x + by * i / n, y); await wait(20); } await wait(100); await touch("touchEnd"); await wait(400); };
    await slow(-57, 40); eq(await p.inputValue("#value"), "205", "four marks"); eq(kinds(await felt()), "8,8,16,8", "a tick each, and 200 a little stronger"); await slow(57, 40); eq([await p.inputValue("#value"), kinds(await felt())].join(" "), "185 16,8,8,8", "the same four on the way back, 200 first");
    for (let i = 0; i < 3; i++) await swipe("weight", -150, 5, 8), await wait(600); const f = await felt(); ok(f.length >= 3 && f.length < 45, "fast swipes: some of the marks, " + f.length); ok(gaps(f) >= 39, "never closer than 40ms: " + gaps(f));
    await tap(...c(await at("w+"))); await wait(250); eq(kinds(await felt()), "8", "+: one light tick"); await tap(...c(await at("w-"))); await wait(250); eq(kinds(await felt()), "8", "-: one"); await touch("touchStart", ...c(await at("w+"))); await wait(900); await touch("touchEnd"); await wait(200); eq(kinds(await felt()), "8", "held down: still one");
    const z = await at("weight"); await tap(z.x + z.width / 2 + 71, z.y + 20); await wait(300); eq(kinds(await felt()), "8", "a tap on a mark: one"); await tap(...c(await at("r+"))); await wait(200); eq(kinds(await felt()), "", "the reps have none"); await p.press("#rk-lift [data-part=weight]", "ArrowRight"); await wait(200); eq(kinds(await felt()), "", "nor do keys");
    await p.fill("#value", "785"); await tap(...c(await at("w+"))); await wait(200); eq(kinds(await felt()), "", "nor + at the end of the ruler");
    await p.fill("#value", "300"); const [x, y] = c(await at("weight")); await touch("touchStart", x, y); for (let i = 1; i <= 8; i++) await touch("touchMove", x, y - i * 8); await touch("touchEnd"); await wait(300); eq([kinds(await felt()), await p.inputValue("#value")].join(), ",300", "nor a scroll");
    // a finger trembling on the line between two marks
    await touch("touchStart", x, y); await touch("touchMove", x - 7, y); for (let i = 0; i < 20; i++) { await touch("touchMove", x - 7 - (i % 2) * 0.8, y); await wait(45); } await touch("touchEnd"); await wait(300); ok((await felt()).length <= 1, "a still finger doesn't flutter"); await t.done("ticks");
  },
  async "ruler: a finger stops it as it coasts, and a scroll doesn't"() {
    const { t, p, at, touch, wait } = await ruler("deadlift", { motion: true }), z = await at("weight"), X = z.x + z.width / 2, Y = z.y + z.height / 2, pos = () => p.evaluate(() => { const m = [...document.querySelectorAll("#rk-lift > svg text")].find((x) => x.getAttribute("font-size") === "19"); return +m.textContent - (+m.getAttribute("x") - 200) / 16 * 5; });
    const flick = async () => { await p.fill("#value", "300"); const t0 = Date.now() / 1000; await touch("touchStart", X + 60, Y, t0); for (let i = 1; i <= 6; i++) await touch("touchMove", X + 60 - i * 20, Y, t0 + i * 0.008); await touch("touchEnd", 0, 0, t0 + 0.05); return parseFloat(await p.inputValue("#value")); };
    let far = await flick(); await touch("touchStart", X, Y); const held = parseFloat(await p.inputValue("#value")); const a = await pos(); await wait(200); eq(await pos(), a, "it stops under the finger"); ok(held < far, `where it was, ${held}, not where it was going, ${far}`); await touch("touchEnd"); await wait(300); eq([await p.inputValue("#value"), await pos()].join(), held + "," + held, "and settles on that mark");
    far = await flick(); await touch("touchStart", X, Y); for (let i = 1; i <= 8; i++) await touch("touchMove", X, Y - i * 8); await touch("touchEnd"); await wait(400); eq([await p.inputValue("#value"), await pos()].join(), far + "," + far, "a scroll that lands on it lets it finish"); await t.done("caught");
  },
  async "ruler: an iPhone's switches change nothing but the feel"() {
    const inside = (p) => p.evaluate(() => document.querySelectorAll("#rk-lift input[switch]").length);
    let r = await ruler("bench_press"), { t, p } = r; eq(await inside(p), 0, "Android has none"); await t.done("android");
    r = await ruler("bench_press", { iphone: true }); ({ t, p } = r); eq(await inside(p), 2, "one in - and one in +, for the weight"); eq(await p.evaluate(() => document.querySelectorAll("input[switch]").length), 2, "and none anywhere else on the page");
    await p.evaluate(() => { window.heard = 0; ["input", "change"].forEach((n) => document.addEventListener(n, () => heard++)); window.flips = 0; document.querySelectorAll("#rk-lift input[switch]").forEach((n) => n.addEventListener("change", () => flips++)); });
    const c = (b) => [b.x + b.width / 2, b.y + b.height / 2]; await p.fill("#value", "185"); await p.evaluate(() => { heard = 0; }); await r.tap(...c(await r.at("w+"))); await r.wait(400); eq([await p.inputValue("#value"), await p.evaluate(() => flips)].join(), "190,1", "a tap on +: one step, one flip"); await r.touch("touchStart", ...c(await r.at("w+"))); await r.wait(800); await r.touch("touchEnd"); await r.wait(200); eq(await p.evaluate(() => [flips, heard].join()), "1,0", "a hold adds none, and the form hears of neither");
    eq(await p.evaluate(() => [...document.querySelectorAll("#rk-lift label, #rk-lift input[switch]")].every((n) => n.getAttribute("aria-hidden") === "true" && (n.tagName === "LABEL" || n.tabIndex === -1))), true, "a screen reader and the Tab key never meet them"); eq(await p.$eval("#rk-lift", (e) => e.offsetHeight), await p.$eval("#rk-lift", (e) => Math.round(e.offsetWidth * 0.6)), "nothing takes up room"); await t.done("iphone");
    // the trial for dragging: ?haptics=drag, on an iPhone only
    r = await ruler("bench_press", { iphone: true, query: "?haptics=drag" }); ({ t, p } = r); eq(await inside(p), 3, "one more, over the ruler"); await p.fill("#value", "185"); await p.evaluate(() => { window.turns = 0; new MutationObserver((l) => { turns += l.length; }).observe(document.querySelector("#rk-lift [data-part=weight] input"), { attributes: true, attributeFilter: ["style"] }); });
    const [x, y] = c(await r.at("weight")); await r.touch("touchStart", x, y); for (let i = 1; i <= 40; i++) { await r.touch("touchMove", x - 57 * i / 40, y); await r.wait(18); } eq([await p.inputValue("#value"), await p.evaluate(() => turns)].join(), "205,4", "four marks, four turns of the switch"); await r.wait(100); await r.touch("touchEnd"); await r.wait(300); eq(await p.inputValue("#value"), "205", "and the drag is what it was"); await t.done("the trial");
  },
  async "ruler: reduced motion, and nothing else has it"() {
    const { t, p, swipe } = await ruler("squat"); await swipe("weight", -70, 4, 8); eq(await p.evaluate(() => [...document.querySelectorAll("#rk-lift line")].some((l) => Math.abs(+l.getAttribute("x1") - 200) < 0.01)), true, "no glide: it is where it's going at once"); eq(await p.inputValue("#value"), "300", "and no coasting"); await p.click("#rk-lift [data-part='w+']"); eq(await p.$eval("#rk-lift > svg", (g) => [...g.lastChild.querySelectorAll("svg")].map((w) => w.firstChild.textContent + w.firstChild.getAttribute("transform")).join("")), "3translate(0 0.000)0translate(0 0.000)5translate(0 0.000)", "nor rolling"); await p.click("#rk-entry .rk-x"); await t.closed();
    for (const id of ["push_ups", "pull_ups", "one_mile", "run_5k", "vo2_max", "resting_heart_rate", "height", "ffmi", "arm_circumference", "waist_circumference"]) { await t.pick(id); await p.waitForSelector("#rk-entry[open]"); eq(await p.locator("#rk-lift").isVisible(), false, id + " keeps its own form"); await p.click("#rk-entry .rk-x"); await t.closed(); }
    await t.done("only the lifts");
  },
  async "every box a note is about turns red, and its number stays put"() {      // the weight and the reps of a lift stayed gray (Dec 2026)
    const t = await open(), p = t.page, L = [["push_ups", "#value", {}], ["vo2_max", "#value", {}], ["resting_heart_rate", "#value", { "#value": "200" }], ["one_mile", "#t-m", {}], ["ffmi", "#value", {}], ["waist_circumference", "#value", {}]];
    for (const [id, box, put] of L) {
      if (page_(p) !== URL_) await p.goto(URL_); await t.pick(id); await p.waitForSelector("#rk-entry[open]"); await p.click("#sex [data-value=m]"); for (const k in put) await p.fill(k, put[k]);
      await p.click("#rk-submit"); await p.waitForFunction(() => { const e = document.querySelector("#rk-entry .form-error"); return e && !e.hidden; }); await p.waitForTimeout(350);
      ok(await p.evaluate((q) => { for (let e = document.querySelector(q); e && !e.classList.contains("field"); e = e.parentElement) { const c = getComputedStyle(e); if (parseFloat(c.borderTopWidth) && c.borderTopColor === getComputedStyle(document.querySelector("#rk-entry .field-invalid label, #rk-entry .field-invalid .label")).color) return true; } return false; }, box), id + " " + box + ": a red outline");
      await p.click("#rk-entry .rk-x"); await t.closed();
    }
    // a lift's two numbers share one panel: it gets the outline, and the number the note is about turns coral
    await t.pick("deadlift"); await p.waitForSelector("#rk-entry[open]"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await p.waitForTimeout(350); const bigs = () => p.$eval("#rk-lift > svg", (g) => [g.lastChild, ...[...g.querySelectorAll("text")].filter((x) => +x.getAttribute("font-size") > 50)].map((x) => x.getAttribute("fill")).join()), high = () => p.$eval("#rk-lift", (e) => Math.round(e.getBoundingClientRect().top));
    eq([await t.error(), await bigs()].join(" "), "Enter the weight and reps. If 315\u00a0lb for 5\u00a0reps is right, tap the weight. #ff9385,#ff9385", "nothing touched: one note for both"); const y0 = await high(); await p.click("#rk-lift [data-part=reps]"); eq([await t.error(), await bigs()].join(" "), "Enter the weight you lifted. If 315\u00a0lb is right, tap it. #ff9385,#fcfbff", "it stays for what is left"); await p.click("#rk-lift [data-part=number]"); await p.waitForTimeout(300); eq([await t.error() || "", await bigs()].join(" "), " #fcfbff,#fcfbff", "both answered: gone"); eq(await high(), y0, "and the form never moved under the thumb"); await p.click("#rk-entry .rk-x"); await t.closed();
    for (const [id, n, had] of [["bench_press", 0, ["#reps", "5"]]]) {
      await t.pick(id); await p.waitForSelector("#rk-entry[open]"); await p.click("#sex [data-value=m]"); if (had.length) await p.fill(...had);
      const seen = () => p.evaluate(() => { const l = document.getElementById("rk-lift"), big = [l.querySelector("svg").lastChild, ...[...l.querySelectorAll("text")].filter((x) => +x.getAttribute("font-size") > 50)].map((x) => x.getAttribute("fill")); return { big, ring: getComputedStyle(l).boxShadow.includes(getComputedStyle(document.body).getPropertyValue("--err").trim() === "#c42b3c" ? "rgb(196, 43, 60)" : "?"), size: l.offsetWidth + "x" + l.offsetHeight }; }), was = await seen();
      await p.click("#rk-submit"); await p.waitForTimeout(350); const now = await seen(), part = n ? "reps" : "weight"; ok(!was.ring && now.ring && now.size === was.size, id + ": a red outline, and nothing changes size"); eq(now.big.map((c) => c === "#ff9385").join(), n ? "false,true" : "true,false", id + ": only the number it is about"); ok(await p.getAttribute(`#rk-lift [data-part=${part}]`, "aria-invalid") === "true" && /rk-error/.test(await p.getAttribute(`#rk-lift [data-part=${part}]`, "aria-describedby")), id + ": tied to it");
      await p.click(n ? "#rk-lift [data-part=reps]" : "#rk-lift [data-part=number]"); ok(!(await seen()).ring && !await t.error() && !await p.getAttribute(`#rk-lift [data-part=${part}]`, "aria-invalid"), id + ": a tap on it answers the note"); eq(await p.inputValue(n ? "#reps" : "#value"), n ? "5" : "185", id + ": with the number shown"); await p.click("#rk-entry .rk-x"); await t.closed();
    }
    await t.done("red boxes");
  },
  async "answering a note leaves the form where it is"() {      // the form once dropped 84px, and the second tap on "+" chose Female (Dec 2026)
    for (const [width, height, how] of [[390, 844, "no-preference"], [320, 568, "reduce"], [1280, 900, "reduce"]]) {
      const at = width + "x" + height, t = await open({ context: { viewport: { width, height }, reducedMotion: how } }), p = t.page, wait = () => p.waitForTimeout(how === "reduce" ? 60 : 420);
      const where = () => p.evaluate(() => [...document.querySelectorAll("#rk-entry button, #rk-entry input")].filter((e) => e.offsetParent && e.getBoundingClientRect().width).map((e) => Math.round(e.getBoundingClientRect().top)).join());
      const same = async (name, act) => { await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await p.waitForTimeout(how === "reduce" ? 60 : 420); ok(await t.error(), at + " " + name + ": asks"); const was = await where(); await act(); await wait(); eq(await t.error(), "", at + " " + name + ": answered"); eq(await where(), was, at + " " + name + ": nothing moves"); };
      await t.start("height"); await wait(); await same("height", async () => { const b = await p.locator(".rk-hb[data-dir='1']").boundingBox(); for (let i = 0; i < 4; i++) { await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(80); } });
      eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed") + " " + await t.text("#height"), "true 6'1\"", at + ": four taps on + are four inches, still a man");
      await t.back(); await t.start("pull_ups"); await wait(); ok(await p.evaluate(() => !document.querySelector(".rk-held")), at + ": the next form starts without the room"); await same("pull-ups", () => p.click('#rk-entry .field:not([hidden]) button[aria-label^="Inc"]:visible'));
      await t.back(); await t.start("run_5k"); await wait(); await same("5K", () => p.fill("#t-m", "25")); await p.click("#rk-submit"); await t.results(); await t.done("steady form " + at);
    }
  },
  async "body fat pictures open into view, and the sheet stays on screen"() {
    for (const [width, height, all, how] of [[320, 568, 3, "reduce"], [390, 664, 6, "reduce"], [390, 844, 9, "reduce"], [390, 844, 9, "no-preference"], [1280, 900, 9, "no-preference"], [1280, 720, 3, "reduce"]]) {
      const at = width + "x" + height + " " + how, t = await open({ context: { viewport: { width, height }, reducedMotion: how } }), p = t.page, wait = () => p.waitForTimeout(how === "reduce" ? 80 : 800);
      const look = () => p.evaluate(() => { const a = document.querySelector("#rk-entry .rk-bottom-body").getBoundingClientRect(), x = document.querySelector("#rk-entry .rk-x").getBoundingClientRect(), s = document.querySelector(".bf-guide summary").getBoundingClientRect(); return { seen: [...document.querySelectorAll(".bf-card")].filter((c) => c.offsetHeight && c.getBoundingClientRect().top >= a.top && c.querySelector(".r").getBoundingClientRect().bottom <= a.bottom).length, top: x.top >= 0, button: s.top >= a.top - 1 && s.bottom <= a.bottom, open: document.querySelector(".bf-guide").open, eager: [...document.querySelectorAll(".bf-card img")].every((i) => i.loading === "eager") }; });
      const good = async (what) => { const l = await look(); ok(l.seen >= all, at + ", " + what + ": pictures with their percentages on screen: " + l.seen); ok(l.top && l.button, at + ", " + what + ": the close button and the examples' own button too"); };
      await t.start("ffmi"); await wait(); await p.evaluate(() => { window.opened_ = 0; document.addEventListener("toggle", (e) => { if (e.target.matches(".bf-guide") && e.target.open) window.opened_++; }, true); });
      await p.click(".bf-guide summary"); await wait(); ok((await look()).button, at + ": asks for a sex, in view"); await p.click("#bf-sex [data-value=f]"); await wait(); await good("after choosing female"); ok((await look()).eager, at + ": the pictures load before they are opened, not as blank cards");
      await p.click(".bf-guide summary"); await wait(); eq((await look()).open, false, at + ": folds away"); eq(await p.evaluate(() => [window.opened_, document.querySelector(".bf-guide").offsetHeight - document.querySelector(".bf-guide summary").offsetHeight].join()), "1,0", at + ": counted as opened once, and it folds to exactly its button"); await p.focus(".bf-guide summary"); await p.keyboard.press("Enter"); await wait(); await good("by keyboard");
      if (how !== "reduce") { await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); await p.evaluate(() => { const s = document.querySelector(".bf-guide summary"); s.click(); setTimeout(() => s.click(), 90); }); await wait(); eq((await look()).open, true, at + ": changed their mind halfway"); await good("halfway"); }
      await t.back(); await t.start("ffmi"); eq((await look()).open, false, at + ": shut the next time"); await t.done("pictures in view " + at);
    }
  },
  async "body fat pictures come into view on a very slow phone, and scrolling by hand wins"() {
    await Promise.all([20, 1].map(async (rate) => {
      const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page, slow = await t.ctx.newCDPSession(p); await t.start("ffmi"); await p.waitForTimeout(900);
      const seen = () => p.evaluate(() => { const a = document.querySelector("#rk-entry .rk-bottom-body").getBoundingClientRect(); return [...document.querySelectorAll(".bf-card")].filter((c) => c.offsetHeight && c.getBoundingClientRect().top >= a.top && c.querySelector(".r").getBoundingClientRect().bottom <= a.bottom).length; });
      await slow.send("Emulation.setCPUThrottlingRate", { rate }); await p.click(".bf-guide summary"); await p.waitForTimeout(rate > 1 ? 1500 : 500); await p.click("#bf-sex [data-value=f]");
      if (rate > 1) { let n = 0; for (let i = 0; i < 24 && n < 9; i++) { await p.waitForTimeout(250); n = await seen(); } eq(n, 9, "slowed " + rate + " times: every picture in view"); }
      else { await p.waitForTimeout(120); const at = await p.evaluate(() => { const a = document.querySelector("#rk-entry .rk-bottom-body"); a.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true })); a.scrollTop = 40; return a.scrollTop; }); await p.waitForTimeout(700); eq(await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop), at, "scrolled back up by hand: it stays there"); }
      await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 }); await t.done("slow pictures " + rate);
    }));
  },
  async "the slider's handle stays inside its track"() {
    for (const width of [320, 390, 1280]) { const t = await open({ context: { viewport: { width, height: 844 } } }), p = t.page; await t.bench(225);
      for (const f of [0, 0.5, 1]) { const o = await p.evaluate((x) => { const g = document.getElementById("rk-range"); g.value = x; g.dispatchEvent(new Event("input", { bubbles: true })); const r = g.getBoundingClientRect(), k = g.parentNode.getBoundingClientRect(); return [r.left - k.left, k.right - r.right, getComputedStyle(g.parentNode, "::before").backgroundImage.includes("calc") || +getComputedStyle(g.parentNode).getPropertyValue("--p")]; }, f); ok(o[0] >= -0.5 && o[1] >= -0.5, width + " at " + f + ": the handle runs between the track's ends: " + o.slice(0, 2)); }
      await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); await p.locator("#rk-range").scrollIntoViewIfNeeded(); const b = await p.locator("#rk-range").boundingBox(); await p.mouse.click(b.x + 2, b.y + 24); const low = +await p.inputValue("#rk-range"); await p.mouse.click(b.x + b.width - 2, b.y + 24); const high = +await p.inputValue("#rk-range"); ok(low < 0.01 && high > 0.99, width + ": both ends can be reached: " + low + ", " + high); await t.done("handle " + width); }
  },
  async "the height buttons stop where the form does"() {
    const t = await open(), p = t.page; await t.start("height");
    for (const units of ["imperial", "metric"]) for (const sex of ["m", "f"]) for (const dir of [-1, 1]) {
      await p.click(pick("units", units)); await p.click(`#sex [data-value=${sex}]`); await p.evaluate((d) => { const b = document.querySelector(`.rk-hb[data-dir="${d}"]`); for (let i = 0; i < 200; i++) b.click(); }, dir);
      const at = await t.text("#height"); await p.click("#rk-submit"); await t.results().catch(() => {}); eq([await t.view(), await t.error()].join(), "results,", at + " is accepted"); if (await t.view() === "results") { await p.click("#rk-change"); await p.waitForSelector("#rk-entry[open]"); }
    }
    await t.done("height ends");
  },
  async "nobody is ranked on a body fat they didn't set"() {
    const start = async (o) => { const t = await open(o), p = t.page; await t.start("ffmi"); await p.click("#sex [data-value=m]"); await p.fill("#value", "180"); await p.click("#height"); return t; };
    const is = (p) => p.evaluate(() => { const b = document.getElementById("bf"), f = b.closest(".field"); return [b.value, document.getElementById("bf-out").textContent, getComputedStyle(document.getElementById("bf-out")).color === "rgb(117, 117, 117)" ? "grey" : "set", b.getAttribute("aria-valuetext"), f.querySelectorAll(".bf-card[aria-pressed=true]").length].join(); });
    const t = await start(), p = t.page; eq(await is(p), "20,20,grey,20%, not set yet,0", "a suggestion, and no picture picked"); await p.click("#rk-submit"); eq(await t.error(), "Set your body fat. If 20% is right, tap it.", "asked for"); eq(await t.view(), "entry", "no result"); eq(await p.getAttribute("#bf", "aria-invalid"), "true", "marked");
    eq(await p.evaluate(() => getComputedStyle(document.getElementById("bf")).borderTopWidth), "0px", "no red box through the slider's end labels"); await p.click("label[for=bf]"); eq(await is(p), "20,20,set,20%,1", "a tap on its number says yes"); eq(await t.error(), "", "and the note goes"); await p.click("#rk-submit"); await t.results(); eq(await p.evaluate(() => BMSaveSource.snapshot().inputs.body_fat), "20", "ranked on it"); await t.done("body fat by tap");
    for (const [how, act, want] of [["Enter", (q) => q.focus("#bf").then(() => q.keyboard.press("Enter")), "20"], ["an arrow key", (q) => q.focus("#bf").then(() => q.keyboard.press("ArrowRight")), "21"], ["a picture", (q) => q.click(".bf-guide summary").then(() => q.click('.bf-card[data-val="15"]')), "15"]]) { const u = await start(), q = u.page; await act(q); eq(await is(q), want + "," + want + ",set," + want + "%,1", how + " sets it"); eq(await u.view(), "entry", how + " doesn't submit"); await q.click("#rk-submit"); await u.results(); await u.done("body fat by " + how); }
    const v = await start({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 420 } } }), w = v.page, cdp = await w.context().newCDPSession(w), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const swipe = async (at, dx, dy) => { await w.evaluate(() => document.getElementById("bf").scrollIntoView({ block: "center" })); await w.waitForTimeout(150); const b = await w.locator("#bf").boundingBox(), x = b.x + b.width * at, y = b.y + b.height / 2, was = await w.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop); await touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", x + dx * i, y + dy * i); await w.waitForTimeout(16); } await touch("touchEnd"); await w.waitForTimeout(250); return await w.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop) - was; };
    for (const at of [0.3, 0.7]) { ok(await swipe(at, 0, -10) > 20, "the page scrolled"); eq(await is(w), "20,20,grey,20%, not set yet,0", "a scroll that starts on the slider doesn't set it"); }
    await swipe(0.3, 8, 0); const slid = await is(w); ok(/,set,/.test(slid) && parseInt(slid) > 25, "a slide does: " + slid); await swipe(0.7, 0, -10); eq(await is(w), slid, "and a later scroll leaves theirs alone"); await v.done("body fat by thumb");
    const e = await start({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 600 } } }), x = e.page, ce = await x.context().newCDPSession(x), tt = (type, px, py) => ce.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y: py }] }); await x.click("#rk-submit"); await x.waitForTimeout(300); const sb = await x.locator("#bf").boundingBox(); await tt("touchStart", sb.x + sb.width * 0.7, sb.y + sb.height / 2); for (let i = 1; i <= 8; i++) { await tt("touchMove", sb.x + sb.width * 0.7, sb.y + sb.height / 2 + i * 10); await x.waitForTimeout(16); } await tt("touchEnd"); await x.waitForTimeout(250); eq([await is(x), await e.error()].join("|"), "20,20,grey,20%, not set yet,0|Set your body fat. If 20% is right, tap it.", "a scroll leaves the note up too"); await x.touchscreen.tap(sb.x + sb.width * 0.7, (await x.locator("#bf").boundingBox()).y + sb.height / 2); eq(await e.error(), "", "a tap clears it"); await e.done("body fat note");
    const g = await start(), m = g.page, b = await m.locator("#bf").boundingBox(), v1 = await m.locator("#value").boundingBox(); await m.locator("#bf").click({ button: "right" }); eq((await is(m)).split(",")[2], "grey", "a right click doesn't set it"); await m.mouse.move(v1.x + 5, v1.y + 5); await m.mouse.down(); await m.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 }); await m.mouse.up(); eq((await is(m)).split(",")[2], "grey", "nor a press that began somewhere else"); await m.click("#rk-submit"); ok(/Set your body fat/.test(await g.error()), "asked"); await m.locator("#bf").scrollIntoViewIfNeeded(); const mb = await m.locator("#bf").boundingBox(); await m.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2); await m.mouse.down(); await m.mouse.move(mb.x + mb.width * 0.6, mb.y + mb.height / 2, { steps: 3 }); eq([await g.error(), (await is(m)).split(",")[2]].join(), ",set", "a mouse slide clears the note as it moves"); await m.mouse.up();
    const y = () => m.evaluate(() => document.querySelector(".bf-guide").getBoundingClientRect().top + scrollY), top = await y(); await m.fill("#value", ""); await m.focus("#bf"); await m.keyboard.press("ArrowLeft"); eq([await g.text("#rk-lean"), await y()].join(), "Add your weight above.," + top, "nothing below moves"); await m.fill("#value", "180"); eq(await y(), top, "nor with a weight");
    await m.focus("#bf"); await m.keyboard.press("Home"); eq(await g.text("#bf-out"), "3", "as lean as the slider goes for men"); await m.click("#sex [data-value=f]"); eq([await g.text("#bf-out"), await g.text("#rk-lean")].join(), "10,About 162 lb of lean mass.", "leaner than the women's slider goes: the number shown is the one used"); await m.click("#rk-submit"); await g.results(); eq(await m.evaluate(() => BMSaveSource.snapshot().inputs.body_fat), "10", "and saved"); await g.done("body fat by mouse");
  },
  async "no body fat pictures until male or female is chosen"() {
    const t = await open(), p = t.page, is = () => p.evaluate(() => [document.getElementById("bf-sex").hidden, document.getElementById("bf-cards").hidden, [...new Set([...document.querySelectorAll("#bf-cards img")].map((i) => i.getAttribute("src").split("/").pop()[0]))].join("")].join());
    await t.start("ffmi"); await p.click(".bf-guide summary"); eq(await is(), "false,true,", "asked first, and nobody's body shown"); eq(await t.text("#bf-hint"), "Choose male or female to see the pictures.", "says so"); await p.click("#bf-sex [data-value=f]"); eq(await is(), "true,false,f", "women's pictures for a woman"); eq(await p.getAttribute("#sex [data-value=f]", "aria-pressed"), "true", "and the form knows"); eq(await t.text("#bf-hint"), "Tap the one that looks most like you. Close enough is fine.", "then what to do");
    eq(await p.evaluate(() => document.querySelectorAll(".bf-card[aria-pressed=true]").length + " " + document.activeElement.id), "0 bf-hint", "none picked for them"); await p.click('.bf-card[data-val="26"]'); eq(await t.text("#bf-out"), "26", "a tap on one sets it"); await p.click("#sex [data-value=m]"); eq(await is(), "true,false,m", "changed at the top, they follow"); await t.done("pictures");
    for (const gap of [80, 300]) { const u = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } } }), q = u.page; await u.start("ffmi"); await q.tap(".bf-guide summary"); await q.waitForTimeout(400); const b = await q.locator("#bf-sex [data-value=m]").boundingBox(); for (let i = 0; i < 2; i++) { await q.touchscreen.tap(b.x + 40, b.y + 24); await q.waitForTimeout(gap); } await q.waitForTimeout(900); eq(await q.evaluate(() => document.getElementById("bf").closest(".field").classList.contains("is-unset")), true, "a double tap on Male doesn't pick a picture too, " + gap + " ms"); await u.done("pictures double tap"); }
  },
  async "scrolling with a thumb on + or - doesn't set a height, tapping and holding do"() {
    const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 390 } } }), p = t.page, h = () => p.evaluate(() => document.getElementById("height").textContent + (document.getElementById("height").classList.contains("is-unset") ? " unset" : "")); await t.start("height"); await p.tap("#sex [data-value=m]"); eq(await h(), "5'9\" unset", "a suggestion");
    const cdp = await p.context().newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }), at = async (d) => { const b = await p.locator(`.rk-hb[data-dir="${d}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    for (const d of [1, -1]) { await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTo(0, 0)); await p.waitForTimeout(100); const [x, y] = await at(d); await touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", x, y - i * 12); await p.waitForTimeout(16); } await touch("touchEnd"); await p.waitForTimeout(150); ok(await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTop) > 20, "the page scrolled"); eq(await h(), "5'9\" unset", "still nobody's height"); }
    // a busy phone: the finger is down past the hold before the scroll is reported. The steps it took are put back
    await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTo(0, 0)); await p.waitForTimeout(100); { const [x, y] = await at(1); await touch("touchStart", x, y); await p.waitForTimeout(560); for (let i = 1; i <= 6; i++) await touch("touchMove", x, y - i * 14); await touch("touchEnd"); await p.waitForTimeout(150); eq(await h(), "5'9\" unset", "a late scroll sets nothing"); await p.evaluate(() => document.querySelector("#rk-entry .rk-bottom-body").scrollTo(0, 0)); await p.waitForTimeout(100); }
    await p.tap(".rk-hb[data-dir='1']"); eq(await h(), "5'10\"", "a tap is one step"); await p.tap(".rk-hb[data-dir='1']"); eq(await h(), "5'11\"", "and the next one"); await p.waitForTimeout(100);
    const [x, y] = await at(-1); await touch("touchStart", x, y); await p.waitForTimeout(900); await touch("touchEnd"); const down = await h(); ok(inches(down) < 69, "holding keeps going: " + down); await p.waitForTimeout(300); eq(await h(), down, "and stops when let go"); await p.tap(".rk-hb[data-dir='1']"); ok(await h() !== down, "the next tap counts"); await t.done("height by thumb");
    const u = await open(), q = u.page, g = () => u.text("#height"); await u.start("height"); await q.click("#sex [data-value=m]"); const b = await q.locator(".rk-hb[data-dir='1']").boundingBox(); await q.mouse.move(b.x + 20, b.y + 20); await q.mouse.down(); await q.mouse.move(b.x + 20, b.y - 80); await q.mouse.up(); eq(await g(), "5'10\"", "a mouse steps on the press"); await q.focus(".rk-hb[data-dir='1']"); await q.keyboard.press("Enter"); eq(await g(), "5'11\"", "dragged off, the next key press still counts");
    const v = await q.locator("#height").boundingBox(); await q.reload(); await u.start("height"); await q.waitForFunction(() => !document.body.classList.contains("rk-hush")); await q.mouse.click(v.x + v.width / 2, (await q.locator(".rk-hstep").boundingBox()).y + 4); eq(await q.evaluate(() => document.getElementById("height").classList.contains("is-unset")), false, "a tap anywhere in the bar's height says yes"); await u.done("height by mouse");
  },
  async "an untouched What If goes along with an edited result, on one side of YOU"() {
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(225); await p.waitForTimeout(1800); await p.waitForFunction(() => !document.querySelector(".rk-roll")); await p.waitForTimeout(200);
    for (const to of ["185", "245", "150"]) {
      await p.evaluate(() => { window.film = []; let n = 0; const go = () => { const q = +document.querySelector("#rk-chart .rk-sq").getAttribute("x") + 5, l = document.querySelector("#rk-chart .rk-whatl"), lead = document.querySelector("#rk-chart .rk-lead").getAttribute("d").match(/^M([\d.]+)/), r = document.querySelector("#rk-chart .rk-dia").getAttribute("d").match(/l([\d.]+)/); film.push([+l.getAttribute("x") - q, Math.abs(lead[1] - q), +r[1]]); if (n++ < 60) requestAnimationFrame(go); }; go(); });
      await p.fill("#rk-score", to); await p.waitForFunction(() => film.length > 60); const f = await p.evaluate(() => film);
      ok(f.every((x) => x[0] > 0 && x[1] < 14 && x[2] < 0.01), "to " + to + ": the label stays on its side, its line on YOU and no diamond shows: " + JSON.stringify(f.find((x) => !(x[0] > 0 && x[1] < 14 && x[2] < 0.01)))); }
    // a number that can't be ranked has no share beside it
    await p.fill("#rk-score", "9999"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-best")).visibility), "hidden", "no share beside 9999"); await p.keyboard.press("Tab"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-best")).visibility) + await p.inputValue("#rk-score"), "visible225", "back with the result they had");
    // few steps: the marker clear of YOU on the left, still their number
    await p.setViewportSize({ width: 1280, height: 900 }); await t.back(); await p.waitForTimeout(500); await t.start("pull_ups"); await p.fill("#value", "2"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(1800);
    const s = await p.evaluate(async () => { const g = document.getElementById("rk-range"); g.value = +g.value - 0.03; g.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 400)); const l = document.querySelector("#rk-chart .rk-whatl"); return [l.textContent, +l.getAttribute("x") + l.textContent.length * 3.6 < +document.querySelector("#rk-chart .rk-sq").getAttribute("x")].join(); });
    eq(s, "2 reps,true", "its line never crosses YOU"); await t.done("untouched");
  },
  async "rolling digits land on the right number, for every rank"() {
    const t = await open(), p = t.page; await t.bench(225); eq(await p.locator(".rk-roll").count(), 0, "reduced motion: no rolling, just the result");
    const bad = await p.evaluate(() => { const out = [], R = RankChart;
      for (let n = 1; n < 100; n++) String(n).split("").forEach((c, i, all) => { let last = -1; for (let ms = 0; ms <= R.LONG; ms += 10) { const f = R.roll(ms, +c, i, all.length), at = f.show[0].n - f.show[0].d; if (at < last - 1e-9 || f.show.some((x) => x.n > +c || !(x.opacity > 0 && x.opacity <= 1)) || (ms >= R.LONG - 65 && (f.show[0].n !== +c || Math.abs(f.show[0].d) > 1e-9 || f.shadow < 1))) out.push(n + "@" + ms); last = at; } });
      return out; });
    eq(bad.join(" "), "", "digits"); await t.done("digits");
    // what the corner shows on the way: "Top" only ever comes down from 99, "Ahead of" only goes up
    const c = await open({ context: { reducedMotion: "no-preference" } }), cp = c.page; await cp.clock.install();
    for (const [lb, word, share] of [[283, "Top", 2], [345, "Top", 1], [600, "Top", 1], [95, "Ahead of", 1], [185, "Ahead of", 2]]) {
      await cp.goto(URL_ + "?corner" + lb); await cp.clock.runFor(2500); await cp.evaluate(() => { document.querySelector("[data-test=squat]").click(); }); await cp.clock.runFor(1500); await cp.waitForFunction(() => document.getElementById("rk-how").dataset.test === "squat");
      await cp.evaluate((lb) => { const e = document.getElementById("value"); e.value = lb; e.dispatchEvent(new Event("input", { bubbles: true })); const r = document.getElementById("reps"); r.value = "1"; r.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#sex [data-value=m]").click(); document.getElementById("rk-submit").click(); }, lb); for (let i = 0; i < 40 && !await cp.locator(".rk-roll").count(); i++) { await cp.waitForTimeout(25); await cp.clock.runFor(16); }
      const seen = []; for (let i = 0; i < 160; i++) { const n = await cp.evaluate(() => { const r = document.querySelector(".rk-best .rk-roll"); return r && [...r.children].filter((k) => +k.style.opacity > 0.05).map((k) => [...k.lastChild.children].filter((x) => x.style.visibility !== "hidden").sort((a, b) => b.style.opacity - a.style.opacity)[0].dataset.n).join(""); }); if (n) seen.push(parseFloat(n)); else if (seen.length) break; await cp.clock.runFor(16); }
      const end = parseFloat(await c.text("#rk-pct")), up = word !== "Top"; eq(await c.text("#rk-best-k"), word, lb + " word"); eq(String(end).replace(/\..*/, "").length, share, lb + " digits: " + end); ok(seen.length > 20 && Math.floor(seen[0]) === (up ? 0 : 99) && seen.every((n, i) => !i || (up ? n >= seen[i - 1] : n <= seen[i - 1])) && Math.abs(seen.at(-1) - end) < 1e-9, lb + " " + word + ": " + [...new Set(seen)].join(" ") + " then " + end); }
    await c.done("the corner's count");
    // the last rolling picture and the real field are the same picture, whatever is in it
    const u = await open({ context: { reducedMotion: "no-preference", deviceScaleFactor: 2 } }), q = u.page; await q.clock.install();
    for (const [id, fill, want] of [["bench_press", { "#value": "315", "#reps": "1" }, "315"], ["run_5k", { "#t-m": "65", "#t-s": "36" }, "1:05:36"], ["height", {}, null], ["arm_circumference", { "#value": "14.7" }, "14.7"]]) {
      await q.goto(URL_ + "?" + id); await q.clock.runFor(2500); await q.evaluate((id) => document.getElementById("rk-tab-" + RankTests.BY_ID[id].cat).click(), id); await q.clock.runFor(400); await q.evaluate((id) => { document.querySelector("[data-test=" + id + "]").click(); }, id); await q.clock.runFor(1500); await q.waitForFunction((id) => document.getElementById("rk-how").dataset.test === id, id);
      for (const k in fill) await q.evaluate(([k, v]) => { const e = document.querySelector(k); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [k, fill[k]]);
      await q.evaluate(() => { document.querySelector("#sex [data-value=m]").click(); document.getElementById("height").click(); document.getElementById("rk-submit").click(); }); for (let i = 0; i < 40 && !await q.locator(".rk-roll").count(); i++) { await q.waitForTimeout(25); await q.clock.runFor(16); }
      const text = await q.inputValue("#rk-score"); if (want) eq(text, want, id); eq(await q.evaluate(() => document.querySelectorAll(".rk-num .rk-roll > span").length), text.length, id + ": a column for every character");
      await q.addStyleTag({ content: "canvas, .rk-card::before, .rk-card::after { visibility: hidden !important }" }); const shot = () => q.locator(".rk-top").screenshot({ animations: "allow" }); await q.evaluate(() => { const roll = RankChart.roll; RankChart.roll = (ms, v, i, n, d) => roll(RankChart.LONG, v, i, n, d); }); await q.clock.runFor(33); eq(await q.locator(".rk-roll").count(), 2, "both numbers still rolling");
      await q.evaluate(() => { const f = RankChart.frame; RankChart.frame = (...a) => Object.assign(f(...a), { unit: 1 }); }); await q.clock.runFor(17); const rolling = await shot(); await q.clock.runFor(2000); eq(await q.locator(".rk-roll").count(), 0, "finished"); ok(rolling.equals(await shot()), id + " " + text + ": no jump when the real number takes over"); }
    await u.done("hand-off");
  },
  async "typing a result waits for the whole number, and the What If line keeps one size"() {
    const t = await open({ init: () => { window.seen_ = []; document.addEventListener("DOMContentLoaded", () => new MutationObserver(() => seen_.push(document.getElementById("rk-cap").textContent)).observe(document.getElementById("rk-cap"), { childList: true, characterData: true, subtree: true })); } }), p = t.page;
    await t.bench(225); await p.evaluate(() => { seen_.length = 0; }); await p.click(".rk-num"); await p.waitForTimeout(60); await p.keyboard.type("315", { delay: 60 }); await p.waitForFunction((x) => document.getElementById("rk-cap").textContent === x, B315.cap); eq(await p.evaluate((ok) => seen_.filter((x) => !ok.includes(x)).join(), [B315.cap, B225.cap]), "", "no flash of what 3 or 31 would rank");
    await p.keyboard.press("Enter"); await p.keyboard.press("Control+A"); await p.keyboard.type("999"); await p.waitForTimeout(400); await p.keyboard.type("9"); ok(/^ENTER /.test(await t.text("#rk-cap")), "too big: the line says what fits"); await p.keyboard.press("Tab"); eq(await p.inputValue("#rk-score"), "315", "and their number comes back"); await p.waitForTimeout(3100); eq(await t.text("#rk-cap"), B315.cap, "then the line under it");
    await t.back(); await p.waitForTimeout(100); await t.start("waist_circumference"); await p.fill("#value", "36"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
    for (const width of [320, 390]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150); const o = await p.evaluate(() => { const l = document.getElementById("rk-then"), g = document.getElementById("rk-range"), z = new Set(); let over = 0; for (let f = 0; f <= 1; f += 0.02) { g.value = f; g.dispatchEvent(new Event("input", { bubbles: true })); z.add(l.style.fontSize); over = Math.max(over, l.offsetWidth - l.parentNode.clientWidth); } return [[...z].join("/"), over]; }); ok(!/\//.test(o[0]) && parseFloat(o[0]) >= 14 && o[1] <= 0, "one size at " + width + ": " + o); }
    await t.done("typing and size");
  },
  async "the result is the biggest number and everything fits, at both extremes"() {
    const t = await open(), p = t.page, L = [["bench_press", { "#value": "785" }, "m"], ["run_5k", { "#t-m": "12", "#t-s": "40" }, "m"], ["run_5k", { "#t-m": "75", "#t-s": "10" }, "f"], ["resting_heart_rate", { "#value": "40" }, "m"]];
    for (const [id, f, sex] of L) { await t.start(id); for (const k in f) await p.fill(k, f[k]); await p.click(`#sex [data-value=${sex}]`); await p.click("#rk-submit"); await t.results();
      for (const width of [320, 390, 1280]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150); await p.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 3000 }).catch(() => {});      // redrawn at the new width; a page that stays too wide still fails below
       
        const m = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), z = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize), a = r(".rk-num"), c = r(".rk-card"), l = r("#rk-then"), i = r(".rk-if"); return { inside: c.right - a.right, size: z("#rk-score"), gap: r(".rk-best").left - a.right, end: c.right - r("#rk-pct").right, line: Math.min(l.left - i.left, i.right - l.right), over: document.documentElement.scrollWidth - innerWidth, off: (() => { const f = r(".rk-field"), n = r("#rk-what"), u = r("#rk-what-u"); return Math.abs((n.left - f.left) - (f.right - (u.width ? u.right : n.right))); })() }; });
        ok(m.off <= 2.5 && m.inside >= 16 && m.size === 36 && m.gap >= 14 && m.end >= 14 && m.end <= 20 && m.line >= 6 && m.over <= 0, id + " at " + width + ": " + JSON.stringify(m)); }
      await p.setViewportSize({ width: 390, height: 844 }); await t.back(); await p.waitForTimeout(100); }
    await t.start("height"); await tall(p, "5'10"); await p.click("#rk-submit"); await t.results(); await p.addStyleTag({ content: "html body.clean.rank main #rk-score { font-size: calc(var(--size, 36px) * 2) !important; }" }); await p.setViewportSize({ width: 389, height: 844 }); await p.waitForTimeout(150); const big = await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById("rk-score")).fontSize)); ok(big > 36 && big <= 72, "very large phone text: bigger, but never cut off: " + big);
    await t.done("extremes");
  },
  async "tabs are even, the caption fits, and zero reps sits at the slider's end"() {
    const t = await open(), p = t.page; await p.goto(URL_);
    for (const width of [390, 320]) { await p.setViewportSize({ width, height: 844 }); ok(await p.locator("#rk-picker .rk-tab").evaluateAll((l) => Math.max(...l.map((b) => b.offsetWidth)) - Math.min(...l.map((b) => b.offsetWidth)) <= 1 && l.every((b) => b.scrollWidth <= b.clientWidth)), "tabs at " + width); }
    await p.setViewportSize({ width: 390, height: 844 }); eq(await t.text("#rk-lede"), "Find out how many people you beat.", "the pitch");
    await t.start("run_5k"); await p.fill("#t-m", "28"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    ok(/^FASTER THAN \d+% OF (WO)?MEN WHO RUN$/.test(await t.text("#rk-cap")), "caption: " + await t.text("#rk-cap")); ok(await p.evaluate(() => document.querySelector(".rk-cap").offsetHeight) <= 24, "one line at 390");
    await p.setViewportSize({ width: 320, height: 640 }); await p.waitForFunction(() => document.querySelector(".rk-chart svg").getBoundingClientRect().width < 300); ok(await p.evaluate(() => { const c = document.querySelector(".rk-cap"); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= innerWidth; }), "one line at 320"); ok(await p.evaluate(() => document.querySelector(".rk-cap").offsetHeight) <= 24, "still one"); await p.setViewportSize({ width: 390, height: 844 });
    await t.back(); await p.waitForTimeout(550);
    await p.click("#rk-tab-strength"); await p.click("[data-test=pull_ups]"); await p.click("#sex [data-value=m]"); await p.waitForFunction(() => !document.getElementById("rk-how").hidden, null, { timeout: 5000 });      // female was remembered and has no pull-up group: the how-to returns with male
    await p.fill("#value", "4"); await p.click("#rk-submit"); await t.results(); await p.focus("#rk-range"); await p.keyboard.press("Home");
    eq(await p.inputValue("#rk-what") + " " + await p.inputValue("#rk-range"), "0 0", "Home is zero reps, at the very left"); await p.keyboard.press("ArrowRight"); eq(await p.inputValue("#rk-what"), "1", "and one step is one rep"); await t.done("tabs and caption");
  },
  async "joke entries, zero reps, and long captions still draw properly"() {
    const t = await open(), p = t.page; await p.goto(URL_);
    const top = await p.evaluate(async () => { const T = RankTests, E = BodymathRank, refs = E.load(await (await fetch("data/push_ups.json")).json()); return Object.values(refs).map((ref) => { const v = 10507, m = RankChart.plan({ ref, ax: T.axis(T.BY_ID.push_ups, ref, "reps", [v]), unitToStored: (x) => E.convert(x, "reps", ref.unit), you: v, what: null }, 324); return Math.min(...m.curve.match(/ [\d.]+/g).map(Number)); }); });
    ok(top.every((y) => Math.abs(y - 37.7) < 0.1), "10,507 push-ups keep the hill's full height: " + top);
    // From lifters to everyone a wide hill becomes a narrow one. It has to stay one hill on the way: it once grew a shoulder (Dec 2026).
    const morph = await p.evaluate(async () => {
      const T = RankTests, E = BodymathRank, bad = []; let n = 0;
      const wide = (line, h) => { const y = 109.7 - h * 72, x = []; for (let i = 1; i < line.length; i++) { const p = line[i - 1], q = line[i]; if ((p[1] > y) !== (q[1] > y)) x.push(p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1])); } return x[x.length - 1] - x[0]; };
      for (const test of T.TESTS) {
        const refs = Object.values(E.load(await (await fetch("data/" + test.id + ".json")).json())).filter((r) => r.d.default), unit = T.unitOf(test, "imperial");
        for (const a of refs) for (const b of refs) { if (a === b || a.d.group.sex !== b.d.group.sex) continue;
          const you = E.convert(b.rankToScore(80), b.unit, unit), plan = (ref, from, part) => RankChart.plan({ ref, ax: T.axis(test, ref, unit, [you]), unitToStored: (v) => E.convert(v, unit, ref.unit), you, what: null, from, part }, 362);
          const A = plan(a), B = plan(b);
          for (const part of [0.001, 0.25, 0.5, 0.75, 0.999]) { const m = plan(b, A, part), l = m.line; n++; let turns = 0, way = 0;
            for (let i = 1; i < l.length; i++) { if (l[i][0] < l[i - 1][0] - 1e-6) turns = 99; const d = Math.sign(+(l[i][1] - l[i - 1][1]).toFixed(6)); if (d && way && d !== way) turns++; if (d) way = d; }
            const off = Math.max(...[0.1, 0.25, 0.5, 0.75].map((h) => Math.abs(wide(l, h) - wide(A.line, h) * (1 - part) - wide(B.line, h) * part)));
            if (turns !== 1 || !(off < 1.5) || Math.abs(l[0][0] - m.L) > 0.1 || Math.abs(l[l.length - 1][0] - m.R) > 0.1 || !isFinite(m.you.y)) bad.push(test.id + " " + a.d.group.sex + " " + part + ": " + turns + " turns, " + off.toFixed(1) + "px off"); } }
      }
      return { n, bad };
    });
    ok(morph.n >= 100 && !morph.bad.length, "one hill all the way between two groups (" + morph.n + "): " + morph.bad.slice(0, 4).join("; "));
    await t.start("pull_ups"); await p.fill("#value", "0"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); await p.click("#rk-method"); ok(/same result as you\. Nobody got a lower one/.test(await t.text("#rk-sheet")), "and the method says what the number means"); await p.keyboard.press("Escape");
    await t.back(); await p.waitForTimeout(550);
    await t.start("vo2_max"); await p.fill("#value", "62"); await p.click("#rk-submit"); await t.results();
    // the longest caption any group can have, at both phone widths: one line, still readable
    for (const [width, least] of [[390, 14.5], [320, 12]]) {
      await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(100);
      const worst = await p.evaluate(async () => {
        const T = RankTests, E = BodymathRank, s = document.getElementById("rk-cap"), room = s.parentNode.clientWidth, out = [1e9, ""]; s.style.fontSize = "20px";
        for (const test of T.TESTS) for (const ref of Object.values(E.load(await (await fetch("data/" + test.id + ".json")).json()))) for (const p of [{ percentile: 0.1, worseShare: 0.001, betterShare: 0.99 }, { percentile: 98, worseShare: 0.98, betterShare: 0.02 }]) {
          s.textContent = T.caption(test, { ...p, among: ref.d.group.among }); const px = Math.min(20, 20 * room / s.offsetWidth); if (px < out[0]) { out[0] = px; out[1] = s.textContent; }
        } return out; });
      ok(worst[0] >= least, "smallest caption at " + width + ": " + worst.join("px "));
    }
    await t.done("odd drawings");
  },
  async "wording, one-line hints, and long names on the profile"() {
    const t = await open({ signedIn: true }), p = t.page; await p.goto(URL_);
    ok(!/Measure|barefoot|any weight for/i.test(await p.locator("#rk-picker").innerText()), "no how-to on the picker"); await p.click("#rk-tab-body"); await p.click("[data-test=height]"); await p.waitForSelector("#rk-entry[open]"); ok(/barefoot/.test(await p.locator("main").innerText()), "there it is"); await t.back(); await p.waitForTimeout(500);
    await t.start("one_mile"); eq(await p.getAttribute("#t-s", "placeholder"), "00", "seconds left empty count as none, so the hint may not say 30"); await p.fill("#t-m", "9"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await t.text("#rk-live"), "", "nothing left over for screen readers"); await p.click("#rk-method"); ok(/walk/i.test(await t.text("#rk-sheet")), "walkers count too"); await p.keyboard.press("Escape"); await t.closed(); await t.back(); await p.waitForTimeout(600);
    await t.start("deadlift"); await p.fill("#value", "155"); await p.click("#rk-submit"); await t.results(); ok(/^My result: Deadlift/.test(await p.evaluate(() => { const e = document.getElementById("rk-score"); return e.getAttribute("aria-label") || e.labels[0].textContent; })), "the score field has a name"); await t.back(); await p.waitForTimeout(600);
    await t.start("waist_circumference"); await p.fill("#value", "34"); await p.click("#rk-submit"); await t.results(); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved");
    for (const width of [390, 320]) { await p.setViewportSize({ width, height: 844 }); await p.goto(BASE + "/profile/"); await p.waitForSelector(".pf-extra"); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "profile fits at " + width); await p.click("[data-hist='x:rank']"); await p.waitForSelector(".pf-long .pf-v"); ok(await p.locator(".pf-long .pf-v").evaluate((e) => e.getBoundingClientRect().height < 80 && e.scrollWidth <= e.clientWidth + 1), "history reads in whole words at " + width); }
    await t.done("wording");
  },
  async "lifters or runners first, then everyone on a tab"() {
    const t = await open(), p = t.page, on = () => p.$$eval("#rk-who button", (b) => b.map((x) => x.textContent + ":" + x.getAttribute("aria-pressed")).join(" ")), pct = async () => +(await t.text("#rk-cap")).match(/\d+/)[0];
    const back = async () => { await t.back(); await p.waitForTimeout(550); };
    await t.start("squat"); await p.fill("#value", "315"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
    eq(await on(), "Vs lifters:true Vs gen pop:false", "opens on lifters"); await p.evaluate(() => { window.changed = 0; document.addEventListener("bm:result-changed", () => changed++); });
    const small = () => p.evaluate(() => getComputedStyle(document.getElementById("rk-then")).fontSize), size = await small(); await p.click("#rk-who [data-among='']"); await p.waitForTimeout(900); eq(await on(), "Vs lifters:false Vs gen pop:true", "over to everyone"); eq(await small(), size, "the line under the slider keeps its size"); ok(/OF (WO)?MEN WORLDWIDE$/.test(await t.text("#rk-cap")), "of men or women"); const all = await pct(), path = await p.getAttribute(".rk-chart .rk-line", "d"); eq(await p.evaluate(() => BMSaveSource.snapshot().inputs.among || ""), "", "saved as everyone");
    await p.click("#rk-who [data-among=lifters]"); await p.waitForTimeout(900);
    eq(await on(), "Vs lifters:true Vs gen pop:false", "switched"); const lifters = await pct(); ok(all >= 99 && lifters > 83 && lifters < 92, "315: " + all + " then " + lifters);
    eq(await t.text("#rk-cap"), "BETTER THAN " + lifters + "% OF MEN WHO LIFT", "caption"); eq(await t.text("#rk-stack-k"), "Better than this % of men who lift", "stack heading"); ok(await p.getAttribute(".rk-chart .rk-line", "d") !== path, "a curve of its own"); ok(/^Bell curve of men who lift\./.test(await p.getAttribute("#rk-chart", "aria-label")), "chart name");
    eq(await t.text("#rk-live"), "Better than " + lifters + "% of men who lift.", "read out"); eq(await p.evaluate(() => changed), 2, "a saved result knows, each time"); eq(await p.evaluate(() => [BMSaveSource.snapshot().inputs.among, BMSaveSource.snapshot().results.r_rank].join()), "lifters,Better than " + lifters + "% of men who lift", "saved as lifters");
    ok(await p.evaluate(() => document.getElementById("rk-who").getBoundingClientRect().height >= 47.5), "tabs are finger-sized");
    await p.click("#rk-method"); ok(/train with weights every week, about 1 in 17 men/.test(await t.text(".rk-sheet-body")) && !/2\.9 billion|whole world/.test(await t.text(".rk-sheet-body")), "method is about lifters"); ok(/share of the men in this group with a lower result/.test(await t.text(".rk-sheet-body")), "and so is the percentage"); await p.keyboard.press("Escape");
    await p.click("#rk-score"); await p.fill("#rk-score", "405"); await p.keyboard.press("Enter"); ok(await pct() >= 96 && /of men who lift/i.test(await t.text("#rk-cap")), "an edit stays among lifters: " + await pct());
    await p.focus("#rk-who [data-among='']"); await p.keyboard.press("Enter"); eq(await on(), "Vs lifters:false Vs gen pop:true", "by keyboard, and back"); ok(/OF (WO)?MEN WORLDWIDE$/.test(await t.text("#rk-cap")), "everyone again");
    // "How you stack up" has the same tabs, and the two always agree: a first-time visitor took two different ones for a mistake (Dec 2026)
    const box = () => p.$$eval("#rk-stack-who button", (b) => b.map((x) => x.textContent + ":" + x.getAttribute("aria-pressed")).join(" ")), first = () => t.text("#rk-rows li:first-child"); eq(await box(), "Vs lifters:false Vs gen pop:true", "the box follows"); const cap = await t.text("#rk-cap"), people = await first();
    await p.click("#rk-stack-who [data-among=lifters]"); eq(await box(), "Vs lifters:true Vs gen pop:false", "and can be changed there"); eq(await on(), "Vs lifters:true Vs gen pop:false", "which changes the result on top as well"); eq(await t.text("#rk-stack-k"), "Better than this % of men who lift", "says so"); ok(await first() !== people, "with other numbers"); ok(cap !== await t.text("#rk-cap") && /OF MEN WHO LIFT$/.test(await t.text("#rk-cap")), "so the two never disagree"); await p.click("#rk-stack-who [data-among='']"); eq(await t.text("#rk-stack-k"), "Better than this % of men worldwide", "and back to everyone");
    await p.click("#rk-who [data-among=lifters]"); eq(await box(), "Vs lifters:true Vs gen pop:false", "follows the top ones too"); await back();
    await t.start("run_5k"); await p.fill("#t-m", "26"); await p.click("#rk-submit"); await t.results(); eq(await on(), "Vs runners:true Vs gen pop:false", "a run opens on runners"); ok(/^FASTER THAN \d+% OF (WO)?MEN WHO RUN$/.test(await t.text("#rk-cap")), await t.text("#rk-cap")); await p.click("#rk-method"); ok(!/VO2|Finnish/i.test(await t.text(".rk-sheet-body")) && /parkrun/i.test(await t.text(".rk-sheet-body")), "sources are the runners' own"); await p.keyboard.press("Escape"); await back();
    // The longest words there are, on the smallest phones: each still on one row, inside its box, wherever the slider is.
    for (const [id, fill] of [["ffmi", async () => { await p.fill("#value", "150"); await p.click("#height"); await p.click("label[for=bf]"); }], ["run_5k", async () => { await p.fill("#t-m", "24"); }]]) for (const w of [320, 360, 375]) {
      await p.setViewportSize({ width: w, height: 800 }); await t.start(id); await p.click("#sex [data-value=f]"); await fill(); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(150);
      const bad = await p.evaluate(() => { const g = document.getElementById("rk-range"), out = new Set(); for (let f = 0; f <= 1; f += 0.02) { g.value = f; g.dispatchEvent(new Event("input", { bubbles: true })); for (const n of ["rk-cap", "rk-then", "rk-stack-k"]) { const e = document.getElementById(n), a = e.getBoundingClientRect(), b = e.parentNode.getBoundingClientRect(); if (a.left < b.left - 0.5 || a.right > b.right + 0.5 || e.offsetHeight > 26) out.add(n + ": " + e.textContent); } } return [...out].join(" / "); });
      eq(bad, "", id + " at " + w + ": one row each"); ok(/women who (lift|run)$/.test(await t.text("#rk-stack-k")), "names who: " + await t.text("#rk-stack-k")); await back();
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await t.start("height"); await p.click("#height"); await p.click("#rk-submit"); await t.results(); ok(!await p.isVisible("#rk-who") && !await p.isVisible("#rk-stack-who"), "no second group for height"); ok(/OF (WO)?MEN WORLDWIDE$/.test(await t.text("#rk-cap")), "height is against everyone"); await back();
    await t.start("run_5k"); await p.fill("#t-m", "24"); await p.click("#rk-submit"); await t.results(); await p.click("#rk-what"); await p.fill("#rk-what", "2230"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-what"), "22:30", "2230 is 22:30"); await p.click("#rk-score"); await p.fill("#rk-score", "90:00:00"); await p.keyboard.press("Enter"); ok(await p.inputValue("#rk-score") === "24:00" && /^ENTER /.test(await t.text("#rk-cap")), "a time that can't be ranked is put back, and it says why: " + await t.text("#rk-cap")); await p.waitForTimeout(3100); ok(/^FASTER THAN/.test(await t.text("#rk-cap")), "then the result is back"); for (const width of [390, 360, 320]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(80); const f = await p.$$eval("#rk-who button, #rk-stack-who button", (b) => b.map((x) => { const r = document.createRange(); r.selectNodeContents(x); return [x.textContent, x.clientWidth - r.getBoundingClientRect().width, r.getClientRects().length]; })); ok(f[0][0] === "Vs runners" && f.every((x) => x[1] >= 4 && x[2] === 1), "tab names fit at " + width + ": " + JSON.stringify(f)); } await p.setViewportSize({ width: 390, height: 844 }); await back();
    // back from signing in: the result returns on the tab it was saved from
    for (const [among, want] of [["lifters", "Vs lifters:true Vs gen pop:false"], ["", "Vs lifters:false Vs gen pop:true"], [undefined, "Vs lifters:false Vs gen pop:true"]]) { await p.evaluate((a) => BMSaveSource.resume({ test: "bench_press", units: "imperial", sex: "f", value: "95 lb", reps: "1", among: a }).then(() => document.getElementById("form").requestSubmit()), among); await p.waitForFunction(() => document.body.dataset.view === "results" && /Bench/.test(document.getElementById("rk-result-h").textContent)); eq(await on(), want, "comes back to " + (among || "everyone")); await back(); }
    await p.evaluate(() => BMSaveSource.resume({ test: "bench_press", units: "imperial", sex: "f", value: "95 lb", reps: "1", among: "" })); await p.waitForSelector("#rk-entry[open]"); await back(); await t.start("deadlift"); await p.fill("#value", "225"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await on(), "Vs lifters:true Vs gen pop:false", "another test opens on lifters");
    await t.done("who");
  },
  async "every way to a result opens on lifters or runners"() {
    const on = (p) => p.evaluate(() => [document.querySelector("#rk-who [aria-pressed=true]").textContent, document.querySelector("#rk-stack-who [aria-pressed=true]").textContent].join());
    for (const calm of ["no-preference", "reduce"]) for (const gap of [60, 250, 500]) {      // the keyboard up: the button is where the tabs will be
      const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 420 }, reducedMotion: calm } }), p = t.page; await t.start("bench_press"); await p.click("#sex [data-value=m]"); await p.fill("#value", "225"); await p.evaluate(() => { const r = document.getElementById("rk-submit").getBoundingClientRect(); scrollBy(0, r.top + r.height / 2 - 290); }); await p.waitForTimeout(80);
      const b = await p.locator("#rk-submit").boundingBox(), x = b.x + b.width * 0.75, y = b.y + b.height / 2; await p.touchscreen.tap(x, y); await p.waitForTimeout(gap); await p.touchscreen.tap(x, y); await t.results(); await p.waitForTimeout(900); eq(await on(p), "Vs lifters,Vs lifters", `a double tap, ${gap} ms apart, motion ${calm}`);
      await p.evaluate(() => document.getElementById("rk-who").scrollIntoView({ block: "center" })); await p.tap("#rk-who button:last-child"); eq(await on(p), "Vs gen pop,Vs gen pop", "a real tap still switches"); await t.done("double tap");
    }
    for (const [w, h, y] of [[390, 420, 107], [844, 390, 100]]) { const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: w, height: h } } }), p = t.page; await t.start("bench_press"); await p.click("#sex [data-value=m]"); await p.fill("#value", "225"); await p.evaluate((to) => { const r = document.getElementById("rk-submit").getBoundingClientRect(); scrollBy(0, r.top + r.height / 2 - to); }, y); await p.waitForTimeout(80);
      const b = await p.locator("#rk-submit").boundingBox(); for (let i = 0; i < 2; i++) { await p.touchscreen.tap(w / 2, b.y + b.height / 2); await p.waitForTimeout(300); } await p.waitForTimeout(900); eq(await t.view(), "results", `nor does it press Back to all tests, ${w}x${h}`); await t.done("double tap by the header"); }
    { const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } } }), p = t.page; await t.start("run_5k"); await p.click("#sex [data-value=m]"); await p.fill("#t-m", "26"); await p.fill("#t-s", "0"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(1900); await p.evaluate(() => { const r = document.getElementById("rk-change").getBoundingClientRect(); scrollBy(0, r.top + r.height / 2 - 832); }); await p.waitForTimeout(80);
      const b = await p.locator("#rk-change").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.touchscreen.tap(x, y); await p.waitForTimeout(350); await p.touchscreen.tap(x, y); await p.waitForTimeout(700); eq([new URL(p.url()).pathname, await t.view()].join(), "/where-do-you-rank/,entry", "nor the button of the form it opens"); await t.done("double tap on Change my details"); }
  },
  async "a double tap on a test, and Back and Forward to a result, change nothing"() {
    const on = (p) => p.evaluate(() => [document.querySelector("#rk-who [aria-pressed=true]").textContent, document.querySelector("#rk-stack-who [aria-pressed=true]").textContent].join());
    for (const calm of ["no-preference", "reduce"]) for (const [w, h] of [[844, 390], [375, 553], [390, 844]]) for (const gap of [120, 250, 350]) { const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: w, height: h }, reducedMotion: calm } }), p = t.page; await p.goto(URL_); await p.waitForTimeout(700);
      const test = p.locator("[data-test=push_ups]"); await test.scrollIntoViewIfNeeded(); const b = await test.boundingBox(); for (let i = 0; i < 2; i++) { await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(gap); } await p.waitForTimeout(700); eq([await t.view(), await t.text("#sec-entry"), await t.error(), await p.locator("#rk-entry [aria-pressed=true]").count()].join(), "entry,Push-Ups,,1", `a double tap opens the form, and leaves it alone, ${w}x${h}, ${gap} ms, ${calm}`); await t.done("double tap on a test"); }
    const t = await open(), p = t.page, pop = () => p.click("#rk-who button:last-child"); await t.bench(225); await pop(); await p.click("#rk-change"); await p.click("#rk-submit"); await t.results(); eq(await on(p), "Vs lifters,Vs lifters", "a result worked out again opens on lifters");
    await pop(); await t.to("squat"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); eq(await on(p), "Vs lifters,Vs lifters", "so does the next test's"); await p.goBack(); await p.waitForFunction(() => /^Bench/.test(document.getElementById("rk-result-h").textContent)); eq(await on(p), "Vs gen pop,Vs gen pop", "Back: as they left it"); ok(/WORLDWIDE$/.test(await t.text("#rk-cap")), "and the line under the graph agrees"); await p.goForward(); await p.waitForFunction(() => /^Squat/.test(document.getElementById("rk-result-h").textContent)); eq(await on(p), "Vs lifters,Vs lifters", "Forward too"); await t.done("ways in");
  },
  async "source links tell analytics nothing"() {
    const t = await open({ init: () => { window.__BM_ANALYTICS_TEST = true; window.sent = []; } }), p = t.page;
    await t.ctx.route(/doi\.org|jamanetwork|nih\.gov/, (r) => r.fulfill({ status: 200, body: "x" }));
    await t.ctx.route("**/ingest/static/array.js", (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "window.posthog={init(){},register(){},identify(){},reset(){},get_distinct_id(){return 'x'},capture(n,o){sent.push(n+JSON.stringify(o||{}))}}" }));
    await t.start("push_ups"); await p.fill("#value", "20"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); await p.click("#rk-method"); await p.click("#rk-sheet .rk-source a"); await p.waitForTimeout(300);
    const sent = (await p.evaluate(() => window.sent)).join(" "); ok(/calculator_used/.test(sent), "a use is counted: " + sent); ok(!/outbound_click|Push|Female|doi/i.test(sent), "but not which test or group"); await t.done("sources");
  },
  async "a second save while the first is failing is kept"() {
    const t = await open({ signedIn: true }), p = t.page; const posts = [];
    await t.ctx.route(/supabase\.co\/rest\/v1\/saved_results/, async (r) => { if (r.request().method() !== "POST") return r.fallback(); posts.push(r.request().postDataJSON().map((x) => x.inputs.score).join("+")); await new Promise((z) => setTimeout(z, 700)); await r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" }); });
    await t.bench(315); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.click("#rk-save"); await p.waitForTimeout(150); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.waitForTimeout(50); await p.click("#rk-save");
    await p.waitForFunction(() => BMAuth.queue().length === 2, null, { timeout: 8000 }); eq(posts.join(" then "), "315 then 315+320", "both are sent"); await t.done("second save");
  },
};

(async () => {
  browser = await chromium.launch(); const only = process.argv[2], names = Object.keys(CASES).filter((n) => !only || n.includes(only));
  await Promise.all([0, 1, 2, 3].map(async (k) => { for (let i = k; i < names.length; i += 4) try { await CASES[names[i]](); } catch (e) { fail++; console.log("  FAIL", names[i] + ":", String(e.message).split("\n").slice(0, 4).join(" | ")); } }));
  await browser.close(); console.log(`where-do-you-rank: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
