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
  t.view = () => page.evaluate(() => document.body.dataset.view);
  t.results = () => page.waitForFunction(() => document.body.dataset.view === "results", null, { timeout: 5000 });
  t.error = () => page.evaluate(() => { const e = document.querySelector("#rk-entry .form-error"); return e && !e.hidden ? e.textContent.trim() : ""; });
  t.start = async (id) => {
    if (page.url() !== URL_) await page.goto(URL_);
    await page.click("#rk-tab-" + await page.evaluate((x) => RankTests.BY_ID[x].cat, id));
    await page.click(`[data-test=${id}]`); await page.click("#rk-go");
    await page.waitForFunction((x) => document.getElementById("rk-how").dataset.test === x, id);
  };
  t.to = async (id) => { await page.click("#rk-pick"); await page.waitForFunction(() => !document.getElementById("rk-menu").getAnimations().length); await page.click("#rk-to-" + id); };      // the dropdown, once it has opened
  t.bench = async (v) => { await t.start("bench_press"); await page.fill("#value", String(v || 315)); await page.click("#sex [data-value=m]"); await page.click("#rk-submit"); await t.results(); };
  return t;
}
const tall = async (p, want) => { for (let i = 0; i < 90; i++) { const [a, b] = [await p.textContent("#height"), want].map((x) => x.split("'").reduce((f, n) => f * 12 + parseInt(n), 0)); if (a === b) return; await p.click(`.rk-hb[data-dir="${a < b ? 1 : -1}"]`); } };      // 5'10"
const inches = (x) => x.split("'").reduce((f, n) => f * 12 + parseInt(n), 0);      // 5'10" -> 70
const pick = (g, v) => `#rk-entry .seg[data-name=${g}] [data-value="${v}"]`;

const CASES = {
  async "home to result and back"() {
    const t = await open(), p = t.page;
    await p.goto(BASE + "/"); const tile = p.locator('a.tile[href="/where-do-you-rank/"]');
    eq((await tile.innerText()).replace(/\s+/g, " ").trim(), "Where Do You Rank?", "home tile");
    await tile.click(); await p.waitForURL(URL_);
    eq(await t.view(), "picker", "opens on the picker");
    eq(await p.locator("#rk-tests [aria-pressed=true]").innerText().then((x) => x.toLowerCase()), "bench press", "Bench is preselected");
    eq(await p.locator("#rk-tests button").count(), 5, "5 strength tests"); for (const cat of ["cardio", "body", "strength"]) { await p.click("#rk-tab-" + cat); await p.waitForTimeout(400); ok(await p.evaluate(() => { const g = document.querySelector("#rk-tests .seg"), a = g.getBoundingClientRect(), b = g.lastElementChild.getBoundingClientRect(); return Math.abs(a.right - b.right) < 1; }), cat + ": no gap after the last test"); }
    const top = () => p.evaluate(() => ["#rk-icon", "#rk-switch", ".site-header a.alltools, .rk-back"].map((q) => Math.round([...document.querySelectorAll(q)].find((n) => n.offsetParent).getBoundingClientRect().top + scrollY)).join());
    await t.start("bench_press"); await p.waitForTimeout(700); const form = await top(); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    await t.bench(315); await p.waitForTimeout(700); eq(await top(), form, "Back, the icon and the dropdown stand where they did on the form");
    eq(await t.text("#rk-cap"), B315.cap, "what 315 beats"); ok(!/percentile|\d(st|nd|rd|th)\b/i.test(await p.locator(".rk-card").innerText()), "no percentile number on the card"); eq(await t.text(".rk-best"), "Top 2%", "the corner: what the line leaves over"); eq(await t.text("#rk-unit") + await t.text("#rk-score-u"), "1RMlb", "a single is a 1RM"); eq(await p.isVisible("#rk-sub"), false, "nothing above the graph");
    ok(p.url() === URL_ && !/\d/.test(await p.title()), "nothing personal in the address or title");
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    await p.click(".site-header a.alltools"); await p.waitForURL(BASE + "/");
    await t.done("home");
  },
  async "back restores the category and test; shared details stay"() {
    const t = await open(), p = t.page;
    await t.start("run_5k"); await p.fill("#t-m", "26"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "still on Cardio"); eq(await p.getAttribute("[data-test=run_5k]", "aria-pressed"), "true", "5K still picked");
    await p.click("[data-test=one_mile]"); await p.click("#rk-go");
    eq(await p.getAttribute("#sex [data-value=f]", "aria-pressed"), "true", "sex carried over");
    await p.goBack(); eq(await t.view(), "picker", "browser Back works");
    await p.click("[data-test=run_5k]"); await p.click("#rk-go"); eq(await p.inputValue("#t-m"), "26", "each test keeps its own result");
    await t.done("back");
  },
  async "editing the score, and the What If stays separate"() {
    const t = await open(), p = t.page; await t.bench(315);
    const you = () => p.locator("#rk-chart").innerHTML(), what = await p.inputValue("#rk-what");
    eq(what + "|" + await t.text("#rk-then") + "|" + await p.getAttribute("#rk-range", "aria-valuetext"), "315|Slide to see where you\u2019d rank|315 lb, same as your result", "the What If starts on YOU"); ok(Math.abs(await p.evaluate(() => { const c = document.querySelector("#rk-chart svg").getBoundingClientRect(), q = document.querySelector(".rk-sq").getBoundingClientRect(), g = document.getElementById("rk-range"), b = g.getBoundingClientRect(); return (q.left + q.width / 2 - c.left) / c.width - g.value; })) < 0.06, "and the slider stands under it");
    const ghosts = () => p.$$eval(".rk-ghost", (l) => l.map((n) => +getComputedStyle(n).opacity).join()); eq(await ghosts(), "1,1", "the What If is there from the start"); eq(await p.$eval(".rk-whatl", (n) => n.textContent + " " + n.getAttribute("opacity")), "315 lb 1.000", "with their own number on it"); ok(await p.evaluate(() => { const q = document.querySelector(".rk-sq"), m = document.querySelector(".rk-lead").getAttribute("d").match(/^M([\d.]+) ([\d.]+)L/); return Math.abs(m[1] - (+q.getAttribute("x") + 5)) < 1 && Math.abs(m[2] - (+q.getAttribute("y") + 5)) < 3; }), "coming off YOU's mark");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "320", "up arrow adds 5"); eq(await p.inputValue("#rk-what"), "320", "and an untouched What If stays with YOU"); eq(await p.textContent(".rk-whatl"), "320 lb", "and so does its number"); eq(await p.locator(".rk-card button").count(), 0, "no keys around the result");
    await p.click(".rk-num"); await p.keyboard.press("Control+A"); await p.keyboard.type("315"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "tap the number and type"); eq(await t.text("#rk-cap"), B315.cap, "the line follows"); await p.evaluate(() => document.activeElement.blur()); const gap = await p.locator(".rk-card").boundingBox(), word = await p.locator("#rk-unit").boundingBox(); await p.mouse.click(gap.x + gap.width - 60, word.y + word.height / 2); ok(await p.evaluate(() => document.activeElement.id !== "rk-score"), "the empty space beside the number is not the number");
    const rank = await t.text("#rk-cap");
    await p.fill("#rk-what", "405"); await p.keyboard.press("Enter");
    eq(await p.inputValue("#rk-score"), "315", "What If leaves the score alone"); eq(await t.text("#rk-cap"), rank, "and the rank");
    ok(+await p.inputValue("#rk-range") > 0.5, "slider follows the field");
    const box = await p.locator("#rk-range").boundingBox(); await p.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    ok(+await p.inputValue("#rk-what") < 250, "field follows the slider: " + await p.inputValue("#rk-what")); ok(/^Better than \d+% of men who lift$/.test(await t.text("#rk-then")), "a lower What If: " + await t.text("#rk-then")); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowDown"); ok(+await p.inputValue("#rk-what") < 250, "and a moved What If stays put when the result is edited");
    await p.fill("#rk-what", "315"); await p.keyboard.press("Enter"); eq(await t.text("#rk-then"), "Slide to see where you\u2019d rank", "the same score"); await p.waitForTimeout(450); eq(await p.textContent(".rk-whatl"), "315 lb", "back on YOU"); ok(!/NaN|undefined/.test(await you()), "coincident markers draw");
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
    eq(await p.inputValue("#reps"), "1", "one rep to start"); await p.click('[aria-label="Fewer reps"]'); eq(await p.inputValue("#reps"), "1", "never below one"); for (let i = 0; i < 13; i++) await p.click('[aria-label="More reps"]'); eq(await p.inputValue("#reps"), "12", "or above twelve"); ok(/close to failure/.test(await t.text("#rk-how")), "a set gets its own advice");
    for (const [v, want] of [["15", /1 to 12/], ["0", /at least 1 rep/], ["", /how many reps/], ["2.5", /whole reps/]]) { await p.fill("#reps", v); await p.click("#rk-submit"); ok(want.test(await t.error()), JSON.stringify(v) + " reps: " + await t.error()); }
    await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "253", "225 x 5, as the 1-Rep Max calculator says it"); eq(await t.text("#rk-unit") + " " + await t.text("#rk-score-u"), "Est 1RM lb", "marked as estimated");
    await p.click("#rk-change"); await p.click(pick("units", "metric")); await p.fill("#value", "100"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score") + await t.text("#rk-score-u"), "113kg", "100 kg x 5"); await p.click("#rk-change"); await p.click(pick("units", "imperial"));
    await p.fill("#reps", "1"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); await p.click(".rk-back"); await p.waitForTimeout(600);
    await t.done("entry");
  },
  async "entry: reps, times, height, pulse, FFMI"() {
    const t = await open(), p = t.page;
    await t.start("push_ups"); await p.fill("#value", "0"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "0", "zero reps rank");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowDown"); eq(await p.inputValue("#rk-score"), "0", "never below zero"); await p.fill("#rk-score", "12.5"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "0", "no half reps");
    await p.click("#rk-change"); await p.fill("#value", "12.5"); await p.click("#rk-submit"); ok(/whole reps/.test(await t.error()), "half reps refused"); await p.click(".rk-back");
    await t.start("pull_ups"); await p.fill("#value", "1"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); ok(+(await t.text("#rk-cap")).match(/\d+/)[0] > 75, "one pull-up is rare for a woman who lifts: " + await t.text("#rk-cap")); await p.click(".rk-back");
    await t.start("run_5k"); await p.fill("#t-m", "24:05"); eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), "24,05", "a pasted time fills the boxes"); await p.fill("#t-s", "75"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/Seconds/.test(await t.error()), "75 seconds refused");
    await p.fill("#t-s", "00"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "24:00", "5K"); ok(/^FASTER/.test(await t.text("#rk-cap")), "faster than"); await p.fill("#rk-what", "22:30"); await p.keyboard.press("Enter"); ok(/^Faster than [\d.]+% of men who run$/.test(await t.text("#rk-then")), "a faster What If: " + await t.text("#rk-then")); await p.click(".rk-back");
    await t.start("height"); await tall(p, "5'10"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "5'10\"", "height"); await p.fill("#rk-what", "6'1"); await p.keyboard.press("Enter"); ok(/^Taller than \d+% of men worldwide$/.test(await t.text("#rk-then")), "height: " + await t.text("#rk-then")); await p.click(".rk-back");
    await t.start("ffmi"); await p.fill("#value", "187.5"); eq(await t.text("#height"), "5'10\"", "height carried over"); await p.click("#sex [data-value=m]"); await p.click("label[for=bf]"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "21.5", "FFMI worked out"); await p.click(".rk-back");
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
          const name = document.getElementById("rk-pick"), g = document.createElement("canvas").getContext("2d"), cs = getComputedStyle(name); g.font = cs.font; if ("letterSpacing" in g) g.letterSpacing = cs.letterSpacing; if (g.measureText(name.textContent).width > name.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 1) out.push("name cut off in the dropdown");
          return out.join("; ");
        });
        eq(bad, "", id + " at " + width); ok(/\d%/.test(await t.text("#rk-cap")), id + " has a rank");
        await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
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
  async "share: the phone's share sheet, or a download"() {
    const init = () => { navigator.canShare = () => true; navigator.share = (d) => { window.shared = { n: d.files.length, type: d.files[0].type, size: d.files[0].size, text: d.text }; return Promise.resolve(); }; };
    const t = await open({ init }), p = t.page; await t.bench(); await p.fill("#rk-what", "500"); await p.keyboard.press("Enter"); await p.click("#rk-share"); await p.waitForFunction(() => window.shared);
    const s = await p.evaluate(() => window.shared); ok(s.n === 1 && s.type === "image/png" && s.size > 20000, "one picture"); ok(s.text.includes("Bench Press: 315 lb 1RM. " + B315.phrase + ". bodymath") && !/500/.test(s.text), "the real result, not the What If: " + s.text); await t.done("share sheet");
    const u = await open({ init: () => { navigator.canShare = undefined; navigator.share = undefined; } }), q = u.page; await u.bench(); await q.click("#rk-share"); await q.waitForSelector(".rk-dl");
    const [d] = await Promise.all([q.waitForEvent("download"), q.click(".rk-dl")]); eq(d.suggestedFilename(), "bodymath-bench-press.png", "file name");
    const f = fs.readFileSync(await d.path()); eq(f.readUInt32BE(16) + "x" + f.readUInt32BE(20), "1080x1350", "picture size"); await u.done("download");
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
      await p.click("#rk-save"); await st("Saved"); await t.to("squat"); await p.fill("#value", "315"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(100); eq(await t.text("#rk-save"), "Save", "Squat isn't saved yet"); await p.goBack(); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.goBack(); await t.results(); await st("Saved");
      await p.goForward(); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.goForward(); await t.results(); await st("Save"); await p.click("#rk-save"); await st("Saved"); await p.waitForTimeout(200); eq((await rows()).map((x) => x.inputs.test + x.inputs.score).join(), "bench_press225,squat315", "both kept, neither overwritten"); await t.done("own card");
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
    await p.goto(URL_); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.waitForTimeout(300); await t.start("vo2_max"); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "sex"); await p.click(".rk-back"); await p.waitForTimeout(600); await t.start("height"); eq(await t.text("#height"), "6'1\"", "height"); await t.done("reuse");
  },
  async "the dropdown switches tests, on the form and on a result"() {
    const t = await open(), p = t.page, h1 = () => t.text("#rk-title"), opts = () => p.$$eval("#rk-menu .rk-group", (l) => l.map((g) => document.getElementById(g.getAttribute("aria-labelledby")).textContent + " " + g.querySelectorAll("[role=option]").length).join()); await p.goto(URL_); ok(!await p.isVisible("#rk-pick"), "not on the picker");
    await t.start("bench_press"); eq(await opts(), "Strength 5,Cardio 4,Physique 4", "all 13 tests, under their categories"); await p.fill("#value", "225"); await p.click("#sex [data-value=m]"); await t.to("squat"); eq([await t.view(), await h1(), await p.inputValue("#value")].join(), "entry,Squat,", "a fresh form for Squat"); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "sex stays"); eq(await p.evaluate(() => document.activeElement.id), "rk-pick", "the dropdown keeps the keyboard");
    await t.to("bench_press"); eq(await p.inputValue("#value"), "225", "Bench kept its weight"); await p.click("#rk-submit"); await t.results(); eq(await t.text("#rk-pick"), "Bench Press", "named on the result"); const benched = await t.text("#rk-cap");
    await t.to("deadlift"); eq([await t.view(), await h1()].join(), "entry,Deadlift", "from a result to the next lift"); await p.fill("#value", "405"); await p.waitForFunction(() => document.getElementById("rk-how").dataset.test === "deadlift"); await p.click("#rk-submit"); await t.results(); eq(await t.text("#rk-title") + await p.inputValue("#rk-score"), "Deadlift405", "ranked");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); eq(await h1() + await p.inputValue("#value"), "Deadlift405", "change my details"); await p.goForward(); await t.results(); eq(await h1() + await p.inputValue("#rk-score"), "Deadlift405", "Forward returns to it"); await p.goBack(); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.goBack(); await t.results();
    eq([await h1(), await t.text("#rk-pick"), await p.inputValue("#rk-score"), await t.text("#rk-cap"), /benched/.test(await t.text("#rk-ask"))].join(), `Bench Press,Bench Press,225,${benched},true`, "Back returns to the Bench result itself"); await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); eq(await h1() + await p.inputValue("#value"), "Bench Press225", "and its own form");
    await p.click("#rk-submit"); await t.results(); await p.goBack(); await p.waitForFunction(() => document.body.dataset.view === "entry"); await t.to("deadlift"); await p.goForward(); await t.results(); eq(await h1(), "Bench Press", "Forward after switching the form"); await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); eq(await h1() + await p.inputValue("#value"), "Bench Press225", "still opens the form of the result on screen"); await t.to("deadlift");
    const list = () => p.evaluate(() => { const b = document.getElementById("rk-pick"), m = document.getElementById("rk-menu"), at = document.getElementById(m.getAttribute("aria-activedescendant")); return [b.getAttribute("aria-expanded"), !m.hidden, m.hidden ? "" : at.textContent, document.activeElement.id].join(); });
    for (const key of ["ArrowDown", "Enter", " "]) { await p.focus("#rk-pick"); await p.keyboard.press(key); eq(await list() + await h1(), "true,true,Deadlift,rk-menuDeadlift", JSON.stringify(key) + " opens the list on the current test, and leaves nothing"); await p.keyboard.press("Escape"); eq(await list(), "false,false,,rk-pick", "Escape closes it and gives the focus back"); }
    await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown"); eq(await list(), "true,true,Push-Ups,rk-menu", "down one"); await p.keyboard.press("Home"); eq(await list(), "true,true,Bench Press,rk-menu", "Home"); await p.keyboard.press("End"); eq(await list(), "true,true,Waist Circumference,rk-menu", "End"); await p.keyboard.type("pu"); eq(await list(), "true,true,Push-Ups,rk-menu", "typing finds a name"); await p.keyboard.type("l"); eq(await list(), "true,true,Pull-Ups,rk-menu", "and narrows it"); eq(await p.locator("#rk-menu [aria-selected=true]").allTextContents().then(String), "Deadlift", "one is marked as current");
    await p.mouse.click(5, 400); eq(await list(), "false,false,,", "a tap outside closes it"); eq(await h1(), "Deadlift", "without changing test"); await p.click("#rk-pick"); await p.click("#rk-pick"); eq((await list()).slice(0, 11), "false,false", "a second tap closes it");
    await p.focus("#rk-pick"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); eq(await list() + await h1(), "false,false,,rk-pickDeadlift", "choosing the same test changes nothing"); const rows = await p.click("#rk-pick").then(() => p.$$eval("#rk-menu [data-to]", (l) => l.map((x) => x.getBoundingClientRect().height))); ok(rows.every((h) => h >= 48), "48px rows: " + rows); await p.keyboard.press("Escape");
     await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); eq(await p.getAttribute("[data-test=deadlift]", "aria-pressed"), "true", "the picker follows"); await p.waitForTimeout(600);
    await t.start("bench_press"); await t.to("run_5k"); eq([await t.view(), await h1(), await p.isVisible("#t-m")].join(), "entry,5K Time,true", "from bench straight to a 5K"); eq(await p.getAttribute("#sex [data-value=m]", "aria-pressed"), "true", "sex comes along"); await p.fill("#t-m", "26"); await p.fill("#t-s", "0"); await p.waitForFunction(() => document.getElementById("rk-how").dataset.test === "run_5k"); await p.click("#rk-submit"); await t.results(); await t.to("height"); eq([await t.view(), await h1()].join(), "entry,Height", "and from a result to another category");
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); eq([await p.getAttribute("#rk-tab-body", "aria-selected"), await p.getAttribute("[data-test=height]", "aria-pressed")].join(), "true,true", "the picker follows into the other category"); await p.waitForTimeout(600); await t.done("dropdown");
    for (const [w, h] of [[390, 844], [390, 664], [320, 568], [844, 390], [1280, 900]]) { const u = await open({ context: { viewport: { width: w, height: h }, reducedMotion: "reduce" } }), q = u.page; await u.start("bench_press"); const bad = [];
      for (const id of await q.evaluate(() => RankTests.TESTS.map((x) => x.id))) {
        if (await q.evaluate(() => document.getElementById("rk-pick").getAttribute("aria-expanded")) === "false") await q.click("#rk-pick"); await q.click("#rk-to-" + id); await q.evaluate(() => scrollTo(0, 0)); await q.click("#rk-pick");
        const m = await q.evaluate(() => { const e = document.getElementById("rk-menu"), r = e.getBoundingClientRect(), on = e.querySelector("[aria-selected=true]").getBoundingClientRect(), cut = (y) => [...e.querySelectorAll("[data-to], .rk-group > span")].some((x) => { const b = x.getBoundingClientRect(); return b.top < y - 9 && b.bottom > y + 9; });
          return [r.bottom <= innerHeight && "fits", on.top >= r.top && on.bottom <= r.bottom && "current test showing", (e.scrollTop < 2 || cut(r.top)) && "more above", (e.scrollTop + e.clientHeight >= e.scrollHeight - 2 || cut(r.bottom)) && "more below"].join(); });
        if (m !== "fits,current test showing,more above,more below") bad.push(id + ": " + m); }
      eq(bad.join(" | "), "", `${w}x${h}: every test opens the list on the screen, itself in view, half a row wherever it goes on`); await u.done("dropdown fits"); }
  },
  async "height: one bar, from the average for the sex picked"() {
    const t = await open(), p = t.page, h = () => t.text("#height"); await t.start("height"); await p.click("#sex [data-value=m]"); eq(await h(), "5'9\"", "men"); await p.click("#sex [data-value=f]"); eq(await h(), "5'4\"", "women"); await p.click(pick("units", "metric")); eq(await h(), "162 cm", "in cm"); await p.click(pick("units", "imperial"));
    await p.click(".rk-hb[data-dir='1']"); eq(await h(), "5'5\"", "+ is an inch"); await p.click("#sex [data-value=m]"); eq(await h(), "5'5\"", "a height they set stays"); await p.click(pick("units", "metric")); eq(await h(), "165 cm", "converted"); await p.click(pick("units", "imperial")); eq(await h(), "5'5\"", "and back unchanged");
    await p.focus("#height"); await p.keyboard.press("ArrowUp"); eq(await h() + await p.getAttribute("#height", "aria-valuetext"), "5'6\"5 feet 6 inches", "arrow keys"); const b = await p.locator(".rk-hb[data-dir='-1']").boundingBox(); await p.mouse.move(b.x + 20, b.y + 20); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); ok(inches(await h()) < 65, "holding keeps going: " + await h()); await t.done("height bar");
  },
  async "how you stack up: by age, and never by body weight"() {
    const t = await open(), p = t.page, rows = () => p.locator("#rk-rows li").evaluateAll((l) => l.map((e) => e.children[0].textContent + " " + e.children[2].textContent)); await t.bench(135);
    const byAge = (await rows()).map((x) => parseInt(x.split(" ")[1])); eq((await rows()).map((x) => x.split(" ")[0]).join(), "18\u201329,30\u201339,40\u201349,50\u201359,60\u201369,70+", "ages first"); ok(byAge.slice(2).every((x, i) => x >= byAge[i + 1]) && byAge[5] > byAge[0], "older groups are easier to beat: " + byAge); eq(await t.text("#rk-stack-h"), "How you stack up by age", "what the box is"); ok(!/body ?weight/i.test(await p.innerText("main")), "no split by body weight");
    const before = (await rows()).join(); await p.fill("#rk-what", "405"); await p.keyboard.press("Enter"); eq((await rows()).join(), before, "a What If leaves it alone"); await p.fill("#rk-score", "315"); await p.keyboard.press("Enter"); await p.fill("#rk-score", "185"); await p.keyboard.press("Enter"); ok((await rows()).join() !== before, "a new score moves it"); await p.click(".rk-back"); await p.waitForTimeout(600);
    await t.start("push_ups"); await p.fill("#value", "30"); await p.click("#rk-submit"); await t.results(); eq((await rows()).length + await t.text("#rk-stack-h"), "6How you stack up by age", "every test has ages"); await t.done("stack");
  },
  async "keyboard only, and touch"() {
    const t = await open(), p = t.page; await p.goto(URL_); await p.focus("#rk-tab-strength"); await p.keyboard.press("ArrowRight"); eq(await p.getAttribute("#rk-tab-cardio", "aria-selected"), "true", "arrows move the tabs"); await p.keyboard.press("Home");
    await p.focus("[data-test=bench_press]"); await p.keyboard.press("Space"); await p.focus("#rk-go"); await p.keyboard.press("Enter"); eq(await t.view(), "entry", "Enter opens the form"); await p.focus("#value"); await p.keyboard.type("315"); await p.focus("#sex [data-value=m]"); await p.keyboard.press("Enter"); await p.focus("#value"); await p.keyboard.press("Enter"); await t.results();
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "320", "arrow keys in the field"); await p.keyboard.press("ArrowDown"); eq(await p.inputValue("#rk-score"), "315", "arrow keys in the field"); await t.done("keyboard");
    const u = await open({ context: { hasTouch: true, isMobile: true, deviceScaleFactor: 3 } }), q = u.page; await q.goto(URL_); await q.tap("[data-test=bench_press]"); await q.tap("#rk-go"); await q.fill("#value", "315"); await q.tap("#sex [data-value=m]"); await q.tap("#rk-submit"); await u.results(); const box = await q.locator(".rk-num").boundingBox(); await q.touchscreen.tap(box.x + box.width - 4, box.y + 6); eq(await q.evaluate(() => document.activeElement.id), "rk-score", "a tap on the unit edits the number too"); await q.fill("#rk-score", "320"); await q.keyboard.press("Enter"); eq(await q.inputValue("#rk-score"), "320", "typed on a phone"); await u.done("touch");
  },
  async "data file missing: says so, and works on the next try"() {
    const t = await open(), p = t.page; let broken = true; await t.ctx.route("**/data/squat.json", (r) => broken ? r.fulfill({ status: 503, body: "" }) : r.continue()); await p.goto(URL_); await p.click("[data-test=squat]"); await p.click("#rk-go"); await p.fill("#value", "315"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit");
    await p.waitForFunction(() => /didn\u2019t load/.test(document.getElementById("rk-entry").textContent)); broken = false; await p.click("#rk-submit"); await t.results(); await t.done("offline");
  },
  async "FFMI from weight, height and body fat"() {
    const t = await open(), p = t.page, slide = (v) => p.evaluate((x) => { const b = document.getElementById("bf"); b.value = x; b.dispatchEvent(new Event("input", { bubbles: true })); }, v), bf = () => t.text("#bf-out"), lean = () => t.text("#rk-lean");
    await t.start("ffmi"); ok(!await p.isVisible('[data-field=variant]'), "one way in: nothing to choose"); eq(await lean(), "Slide to set yours.", "no lean mass before it's theirs"); await p.click("#rk-submit"); ok(/male or female/.test(await t.error()), "sex first"); for (const [x, lo, eg] of [["f", "10", "140"], ["m", "3", "180"]]) { await p.click(`#sex [data-value=${x}]`); eq([await p.getAttribute("#bf", "min"), await t.text("#bf-lo"), await p.getAttribute("#value", "placeholder")].join(), lo + "," + lo + "%,e.g. " + eg, "the slider's end and the example fit who it is"); }
    await p.click("#sex [data-value=m]"); eq(await bf(), "20", "men start at 20%"); await p.click("#sex [data-value=f]"); eq(await bf(), "28", "women at 28%"); await p.click("#rk-submit"); ok(/Enter your weight/.test(await t.error()), "then weight: " + await t.error()); await p.click("#sex [data-value=m]");
    await p.fill("#value", "180"); eq(await lean(), "Slide to set yours.", "nor from a body fat they didn't choose"); await slide(20); eq(await lean(), "About 144 lb of lean mass.", "lean mass once they have"); await slide(15); eq(await bf() + await lean(), "15About 153 lb of lean mass.", "and as the slider moves"); await p.click("#sex [data-value=f]"); eq(await bf(), "15", "a body fat they set stays"); await p.click("#sex [data-value=m]");
    await p.click(".bf-guide summary"); eq(await p.locator(".bf-card").count(), 9, "9 example pictures"); await p.click('.bf-card[data-val="26"]'); eq(await bf() + await lean(), "26About 133 lb of lean mass.", "a picture sets it"); ok(await p.evaluate(() => document.querySelector('.bf-card[data-val="26"] img').getAttribute("src").includes("/m-26")), "men's pictures for men");
    await p.click(pick("units", "metric")); eq(await lean() + await bf(), "About 60 kg of lean mass.26", "in kg"); await p.click(pick("units", "imperial")); eq(await p.inputValue("#value"), "180", "and back"); await slide(20); await tall(p, "5'10"); await p.click("#rk-submit"); await t.results();
    eq([await p.inputValue("#rk-score"), await t.text("#rk-unit"), await t.text("#rk-cap")].join(), "20.7,Est FFMI," + rankAt("ffmi", "m", 20.66).cap, "180 lb, 5'10\", 20% is 65.3 kg over 1.778 m squared"); eq(await p.evaluate(() => { const i = BMSaveSource.snapshot(); return [i.results.r_score, i.inputs.value, i.inputs.body_fat, i.inputs.estimated].join(); }), "FFMI 20.7 est.,180 lb,20,true", "saved as an estimate, not a 1RM"); await p.click("#rk-share"); await p.waitForSelector(".rk-shot"); ok(/^My FFMI: 20\.7 \(estimated\)\. More muscular/.test(await p.getAttribute(".rk-shot", "alt")), "shared: " + await p.getAttribute(".rk-shot", "alt")); await p.keyboard.press("Escape"); ok(/fat off your weight/.test(await (async () => { await p.click("#rk-method"); return t.text("#rk-sheet"); })()), "the method says how"); await p.keyboard.press("Escape");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq([await p.inputValue("#rk-score"), await t.text("#rk-unit")].join(), "21,FFMI", "an edited score isn't an estimate"); await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); eq([await p.inputValue("#value"), await bf(), await t.text("#height")].join(), "180,20,5'10\"", "their weight and body fat are left alone"); await p.fill("#value", "900"); await p.click("#rk-submit"); ok(/gives an FFMI of \d/.test(await t.error()), "too much: " + await t.error()); await t.done("ffmi");
  },
  async "FFMI as a guest: signing in brings back the same score and details"() {
    const t = await open(), p = t.page; await t.start("ffmi"); await p.fill("#value", "180"); await p.click("#sex [data-value=m]"); await p.click("#height"); await p.click(".bf-guide summary"); await p.click('.bf-card[data-val="15"]'); await p.click("#rk-submit"); await t.results(); await p.waitForFunction(() => window.BMAuth); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); const now_ = await p.inputValue("#rk-score"); await p.waitForTimeout(100); await p.click("#rk-save"); await p.waitForSelector(".bm-save[data-state=local]");
    await p.click(".bm-save [data-act=google]"); await p.waitForFunction(() => { const s = document.getElementById("rk-save"); return !!s && document.body.dataset.view === "results" && s.dataset.state === "saved"; }, null, { timeout: 10000 });
    eq(await p.inputValue("#rk-score"), now_, "the edited score"); const i = t.db[0].inputs; eq([i.value, i.body_fat, i.height, t.db[0].results.r_test].join(), "180 lb,15,69 in,Muscle Mass", "saved with the real details"); await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); eq(await p.inputValue("#value") + await t.text("#bf-out"), "18015", "and back on the form"); await t.done("ffmi guest");
  },

  async "times typed key by key, with colons"() {
    const t = await open(), p = t.page;
    for (const [id, box, keys, want] of [["run_5k", "#t-m", "24:30", ",24,30"], ["one_mile", "#t-m", "7:45", ",7,45"], ["run_5k", "#t-m", "52.10", ",52,10"], ["run_5k", "#t-m", "2430", ",24,30"], ["run_5k", "#t-m", "1:05:00", ",65,00"], ["run_5k", "#t-m", "105:20", ",105,20"], ["run_5k", "#t-m", "65:00", ",65,00"], ["one_mile", "#t-m", "830", ",8,30"], ["one_mile", "#t-m", "1030", ",10,30"], ["one_mile", "#t-m", "10:05", ",10,05"]]) {
      await t.start(id); for (const b of ["#t-h", "#t-m", "#t-s"]) if (await p.isVisible(b)) await p.fill(b, "");
      await p.focus(box); await p.keyboard.type(keys); eq((await Promise.all(["#t-h", "#t-m", "#t-s"].map((b) => p.inputValue(b)))).join(), want, id + " " + keys); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker");
    }
    for (const [text, want] of [["2430", "24,30"], ["24:30", "24,30"], ["1:05:00", "65,00"], ["10500", "65,00"]]) {      // pasted into the first box
      await t.start("run_5k"); await p.fill("#t-m", ""); await p.fill("#t-s", ""); await p.focus("#t-m"); await p.evaluate((x) => { const e = document.getElementById("t-m"); e.value = x; e.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" })); }, text);
      eq([await p.inputValue("#t-m"), await p.inputValue("#t-s")].join(), want, text + " pasted"); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); }
    await t.done("typed times");
  },
  async "typing a score: half-typed numbers leave nothing behind"() {
    const t = await open(), p = t.page, ticks = () => p.evaluate(() => [...document.querySelectorAll("#rk-chart .rk-tick")].map((e) => e.textContent + "@" + Math.round(e.getAttribute("x"))).join()); await t.bench(315);
    const type = async (sel, v) => { await p.click(sel); await p.waitForTimeout(50); await p.keyboard.press("Control+A"); await p.keyboard.type(v); }, first = await ticks();
    await type("#rk-what", "415"); await p.keyboard.press("Enter"); const typed = await ticks(); eq(typed, first, "415 typed doesn't rescale the axis");
    await type("#rk-score", "99999"); ok(/ENTER \d+ TO/.test(await t.text("#rk-cap")), "says what fits: " + await t.text("#rk-cap")); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "315", "too big goes back to 315"); ok(/^ENTER \d+ TO/.test(await t.text("#rk-cap")), "and it still says why"); await p.waitForTimeout(3100); eq(await t.text("#rk-cap"), B315.cap, "and its caption, a moment later"); eq(await ticks(), first, "and its axis");
    eq(await p.evaluate(() => document.activeElement.id), "rk-score", "Enter keeps the keyboard in the field"); for (let i = 0; i < 4; i++) await p.keyboard.press("Backspace"); await p.keyboard.press("Tab"); eq(await p.inputValue("#rk-score"), "315", "an emptied field goes back to 315");
    await p.click("#rk-change"); eq(await p.inputValue("#value"), "315", "the form was never told 31"); await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results();
    const ink = () => p.evaluate(() => getComputedStyle(document.getElementById("rk-cap")).color), cyan = await ink(); await type("#rk-score", "99999"); await p.keyboard.press("Tab"); ok(await ink() !== cyan, "a note about the number doesn't look like a result"); eq(await p.inputValue("#rk-score"), "253", "an estimated max comes back"); ok(/Est 1RM/.test(await t.text("#rk-unit")), "still marked as estimated"); await type("#rk-score", "253"); await p.keyboard.press("Tab"); eq(await t.text("#rk-unit"), "Est 1RM", "typing the same number again changes nothing"); await type("#rk-score", "9999"); await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); eq(await p.inputValue("#rk-score"), "255", "the arrow steps from the real score, not a half-typed one"); await p.click("#rk-change"); await p.fill("#value", "850"); await p.fill("#reps", "10"); await p.click("#rk-submit"); ok(/estimated 1-rep max of 1,133 lb\. We can rank 10 to 785 lb/.test(await t.error()), "says why 850 x 10 is too much: " + await t.error()); await p.fill("#value", "225"); await p.fill("#reps", "5"); await p.click("#rk-submit"); await t.results(); await p.click("#rk-change"); eq(await p.inputValue("#reps"), "5", "still five reps in the form"); eq(await p.inputValue("#value"), "225", "with its weight");
    await p.click(pick("units", "metric")); await p.fill("#reps", "1"); await p.fill("#value", "100"); await p.click("#rk-submit"); await t.results(); await type("#rk-score", "142,5"); await p.keyboard.press("Enter"); eq(await p.inputValue("#rk-score"), "142.5", "a decimal comma"); await t.done("typing");
  },
  async "going back: double taps, the open sheet, and Forward after changes"() {
    const t = await open({ signedIn: true }), p = t.page;
    for (const gap of [0, 80, 250]) { await t.bench(315); await p.waitForFunction(() => !document.body.classList.contains("rk-hush")); const b = await p.locator(".rk-back").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.mouse.click(x, y); await p.waitForTimeout(gap); await p.mouse.click(x, y); await p.waitForTimeout(400); eq(p.url() + await t.view(), URL_ + "picker", "a double tap stays on the tests, " + gap + " ms"); await p.waitForTimeout(400); }
    await t.bench(315); await p.click("#rk-method"); await p.goBack(); ok(!await p.evaluate(() => document.getElementById("rk-sheet").open), "Back closes the sheet"); eq(await t.view(), "entry", "on the form");
    await p.click("#sex [data-value=f]"); await p.click(pick("units", "metric")); await p.fill("#value", "60"); await p.goForward(); await t.results(); await p.waitForFunction(() => window.BMAuth && BMAuth.user());
    await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved"); const r = t.db[0]; eq([r.inputs.sex, r.inputs.units, r.inputs.value, r.results.r_rank].join(), "m,imperial,315 lb," + B315.phrase, "saves the answers behind the result, not unsubmitted ones");
    await p.focus("#rk-score"); await p.keyboard.press("ArrowUp"); await p.focus("#rk-range"); const what = await p.inputValue("#rk-what"); await p.keyboard.press("Enter"); eq([await p.inputValue("#rk-score"), await p.inputValue("#rk-what")].join(), "320," + what, "Enter on the slider changes nothing"); await t.done("going back");
  },
  async "a slow file only ever submits its own test"() {
    const t = await open(), p = t.page; let free; const held = new Promise((r) => { free = r; }); await t.ctx.route("**/data/squat.json", async (r) => { await held; await r.continue(); });
    await p.goto(URL_); await p.click("[data-test=squat]"); await p.click("#rk-go"); await p.fill("#value", "315"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); ok(/One second/.test(await t.text("#rk-submit")), "waits"); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(600);
    await t.start("push_ups"); eq(await t.text("#rk-submit"), "See where I rank", "the next test isn't waiting"); await p.fill("#value", "3"); free(); await p.waitForTimeout(400); eq(await t.view(), "entry", "and isn't submitted for them"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "3", "until they ask"); await t.done("slow");
  },
  async "errors are on screen, and tied to their field"() {
    for (const [width, height] of [[375, 667], [390, 664], [320, 568], [1280, 720]]) {
      const t = await open({ context: { viewport: { width, height } } }), p = t.page; await t.start("bench_press"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit");
      const e = await p.locator("#rk-error").boundingBox(); ok(e && e.y >= 0 && e.y + e.height <= height, `message visible at ${width}x${height}: ` + JSON.stringify(e)); ok(/rk-error/.test(await p.getAttribute("#value", "aria-describedby")), "described by it");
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
    const watch = () => p.evaluate(() => { const list = window.steps_ = [], o = (n) => +getComputedStyle(n).opacity; const go = (at) => { if (window.steps_ !== list) return; const pick = document.getElementById("rk-pick"); list.push({ at: at || 0, y: pick.getBoundingClientRect().top, clear: o(pick.closest(".hero")) * o(document.querySelector(".site-header")), form: o(document.getElementById("form")), view: document.body.dataset.view }); requestAnimationFrame(go); }; go(); });
    const seen = async () => { await p.waitForFunction(() => window.steps_.at(-1).form === 1, null, { timeout: 2000 }).catch(() => {}); return p.evaluate(() => { const s = window.steps_; window.steps_ = null; return s; }); };      // a busy machine may still be fading in: calmly() says if it never does
    const calmly = (s, what) => { ok(s.every((f) => f.clear === 1), what + ": the header and dropdown never blink"); const jump = Math.max(...s.slice(1).map((f, i) => Math.abs(f.y - s[i].y) / frames(s[i].at, f.at))); ok(jump < 14, what + ": they never jump (" + jump.toFixed(1) + "px in a frame)"); const at = s.findIndex((f, i) => i && f.view !== s[i - 1].view); if (at > 0 && s[at].at - s[at - 1].at < 40) ok(s[at].form < 0.5 && s[at - 1].form < 0.5, what + ": the page changes while nothing is showing: " + [s[at - 1].form, s[at].form]); ok(s.at(-1).form === 1, what + ": and it all comes back"); };
    await p.evaluate(() => scrollTo(0, 60)); await p.waitForTimeout(100); await watch(); await p.locator("#rk-submit").dispatchEvent("click"); await p.waitForTimeout(700); calmly(await seen(), "see where I rank"); eq(await p.evaluate(() => scrollY + String(document.querySelector("main").inert)), "0false", "at the top, and live again");
    await p.waitForTimeout(1500); await watch(); await t.to("squat"); await p.waitForTimeout(800); calmly(await seen(), "another lift, from a result"); await watch(); await t.to("deadlift"); await p.waitForTimeout(800); calmly(await seen(), "another lift, from the form"); await p.goBack(); await t.results().catch(() => {}); await p.waitForTimeout(600);
    // the slider, dragged slowly from one end to the other: nothing may hop
    const b = await p.locator("#rk-range").boundingBox(), x = (f) => b.x + 12 + (b.width - 24) * f; await p.mouse.move(x(0.98), b.y + b.height / 2); await p.mouse.down();
    await p.evaluate(() => { const l = window.drag_ = []; const go = (at) => { if (window.drag_ !== l) return; const w = document.querySelector(".rk-whatl"), d = document.querySelector(".rk-dia"), q = document.getElementById("rk-ask").getBoundingClientRect(); l.push([+w.getAttribute("x") + w.textContent.length * 3.6, +w.getAttribute("y"), +d.getAttribute("d").match(/^M([\d.]+)/)[1], q.left, at || 0, +w.getAttribute("opacity")]); requestAnimationFrame(go); }; go(); });
    const svg = await p.evaluateHandle(() => document.querySelector("#rk-chart svg")); for (let i = 0; i <= 150; i++) { await p.mouse.move(x(0.98 - 0.94 * i / 150), b.y + b.height / 2); await p.waitForTimeout(8); } await p.mouse.up(); const drag = await p.evaluate(() => { const l = window.drag_; window.drag_ = null; return l; });
    const most = (k) => Math.max(...drag.slice(1).map((f, i) => Math.abs(f[k] - drag[i][k]) / frames(drag[i][4], f[4]))); ok(drag.length > 60 && most(2) < 14, "the diamond follows the finger: " + most(2).toFixed(1)); const shown = (i) => Math.min(drag[i][5], drag[i + 1][5]) > 0.35, slid = Math.max(...drag.slice(1).map((f, i) => shown(i) ? Math.abs(f[0] - drag[i][0]) / frames(drag[i][4], f[4]) : 0)); ok(slid < 26, "its label glides, and only changes sides while it is out of sight: " + slid.toFixed(1)); const hop = Math.max(...drag.slice(1).map((f, i) => !shown(i) ? 0 : Math.abs(f[1] - drag[i][1]) - 2.7 * Math.max(Math.abs(f[0] - drag[i][0]), Math.abs(f[2] - drag[i][2])))); ok(hop < 1.6, "up and down it climbs at a steady pace, however fast the finger is: " + hop.toFixed(1)); ok(most(3) < 0.1, "the question around the number stands still: " + most(3)); ok(await svg.evaluate((s) => s.isConnected), "and the chart isn't redrawn"); await t.done("steps");
  },
  async "scrolled part-way, interrupted, or changing category: still one clean movement"() {
    for (const [h, y] of [[750, 127], [664, 140], [664, 213]]) {
      const t = await open({ context: { reducedMotion: "no-preference", viewport: { width: 390, height: h } } }), p = t.page; await t.start("squat"); await p.fill("#value", "315"); await p.click("#sex [data-value=m]"); await p.waitForTimeout(500);
      await p.evaluate((to) => { document.activeElement.blur(); scrollTo(0, to); window.over_ = 0; const back = document.querySelector(".rk-back"), tile = document.getElementById("rk-pick"), head = document.querySelector(".site-header"); const go = () => { if (+getComputedStyle(head).opacity > 0.05 && tile.getBoundingClientRect().top < back.getBoundingClientRect().bottom && back.getBoundingClientRect().bottom > 0) window.over_ += 1; if (window.over_ != null) requestAnimationFrame(go); }; go(); }, y);
      await p.locator("#rk-submit").dispatchEvent("click"); await p.waitForTimeout(700); eq(await p.evaluate(() => window.over_), 0, `${h} tall, scrolled ${y}: the title never slides over the header`); await t.done("scrolled");
    }
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(250); await p.waitForTimeout(1900); const b = await p.locator("#rk-range").boundingBox(), x = (f) => b.x + 12 + (b.width - 24) * f;
    await p.evaluate(() => { const l = window.v_ = []; const go = () => { l.push(+document.getElementById("rk-range").value); requestAnimationFrame(go); }; document.getElementById("rk-range").addEventListener("input", go, { once: true }); });
    await p.locator("#rk-who button[aria-pressed=false]").click(); await p.mouse.move(x(0.6), b.y + 24); await p.mouse.down(); for (let i = 1; i <= 25; i++) { await p.mouse.move(x(0.6 - 0.4 * i / 25), b.y + 24); await p.waitForTimeout(12); } await p.mouse.up();
    ok(await p.evaluate(() => window.v_.length > 8 && window.v_.every((v, i) => !i || v <= window.v_[i - 1] + 1e-6)), "dragging while the curve changes group: the thumb only follows the finger"); await t.done("interrupted");
    const u = await open({ context: { reducedMotion: "no-preference" } }), q = u.page; await q.goto(URL_); await q.waitForTimeout(400); await q.click("#rk-tab-cardio"); await q.click("#rk-tab-body"); await q.click("#rk-tab-strength"); await q.waitForTimeout(500);
    eq(await q.evaluate(() => { const g = document.querySelector("#rk-tests .seg"); return [g.children.length, getComputedStyle(g).opacity, document.querySelector("#rk-tests [aria-pressed=true]").dataset.test].join(); }), "5,1,bench_press", "quick taps through the categories end on the right buttons, fully shown");
    await q.click("#rk-tab-body"); await q.click("#rk-go"); await q.waitForFunction(() => document.body.dataset.view === "entry"); eq(await u.text("#rk-title"), "Height", "and Enter right after a tap opens the new category's test"); await u.done("quick category");
  },
  async "the What If label is on the side its number belongs on, both ways across YOU"() {
    const t = await open(), p = t.page;
    for (const [id, val] of [["bench_press", { "#value": "208" }], ["run_5k", { "#t-m": "26", "#t-s": "00" }]]) {
      await t.start(id); for (const k in val) await p.fill(k, val[k]); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
      const wrong = await p.evaluate(async () => { const g = document.getElementById("rk-range"), home = +g.value, out = [], read = (s) => { const n = document.querySelector(s); return +n.getAttribute("x"); };
        for (const way of [1, -1, 1]) for (let d = -0.05; d <= 0.0501; d += 0.0025) { g.value = home + way * d; g.dispatchEvent(new Event("input", { bubbles: true })); if (document.getElementById("rk-then").textContent.startsWith("Slide")) continue; const l = document.querySelector(".rk-whatl"), mid = +l.getAttribute("x") + l.textContent.length * 3.6; if ((mid > read(".rk-sq") + 5) !== (way * d > 0)) out.push(l.textContent); }
        return out; });
      eq(wrong.join(), "", id); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(100); }
    // Passing the word YOU on the way across, the label is out of sight, outline and all.
    const u = await open({ context: { reducedMotion: "no-preference" } }), q = u.page; await u.start("resting_heart_rate"); await q.fill("#value", "68"); await q.click("#sex [data-value=m]"); await q.click("#rk-submit"); await u.results(); await q.waitForTimeout(1900);
    const over = await q.evaluate(async () => { const g = document.getElementById("rk-range"), home = +g.value, out = []; let met = 0; const go = (v) => { g.value = v; g.dispatchEvent(new Event("input", { bubbles: true })); };
      for (const [a, b] of [[0.03, -0.03], [-0.03, 0.03]]) { go(home + a); await new Promise((r) => setTimeout(r, 300)); go(home + b); for (let i = 0; i < 24; i++) { await new Promise(requestAnimationFrame); const l = document.querySelector(".rk-whatl"), m = l.getBBox(), y = document.querySelector(".rk-youl").getBBox(); if (+getComputedStyle(l).opacity < 0.5) met++; if (m.x < y.x + y.width && m.x + m.width > y.x && m.y + 3 < y.y + y.height && m.y + m.height > y.y + 3) { if (+getComputedStyle(l).opacity > 0.05) out.push(l.textContent + " " + getComputedStyle(l).opacity); } } }
      return [met > 0, out.join()].join("|"); });
    eq(over, "true|", "never over the word YOU"); await u.done("across YOU");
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
    const sample = () => { window.film = []; const go = () => { const l = document.querySelector(".rk-line"), th = document.getElementById("rk-score-u"); if (l && th && document.body.dataset.view === "results") { const b = th.getBoundingClientRect(), sq = document.querySelector(".rk-sq"), y = l.getAttribute("d").match(/[\d.]+(?=L|$)/g).map(Number); film.push({ live: l.hasAttribute("opacity"), th: +getComputedStyle(th).opacity, word: document.getElementById("rk-score").value + document.querySelector(".rk-num").textContent, at: [b.left.toFixed(2), (b.top - document.querySelector(".rk-card").getBoundingClientRect().top).toFixed(2), b.width.toFixed(2), getComputedStyle(th).transform].join(), x: +sq.getAttribute("x"), peak: Math.min(...y), fill: +document.querySelector(".rk-fill").getAttribute("width"), cap: +getComputedStyle(document.getElementById("rk-cap")).opacity }); } if (film.length < 400) requestAnimationFrame(go); }; requestAnimationFrame(go); };
    const t = await open({ context: { reducedMotion: "no-preference" }, init: () => { window.frames_ = []; new MutationObserver((l) => { const m = l.find((x) => x.attributeName === "opacity" && x.target.classList.contains("rk-line")); if (m) frames_.push(1); }).observe(document, { subtree: true, attributes: true, attributeFilter: ["opacity"] }); } }), p = t.page; await t.ctx.addInitScript(sample);
    const quiet = async (what) => { await p.waitForTimeout(350); eq(await p.evaluate(() => frames_.splice(0).length + document.querySelectorAll(".rk-roll").length), 0, "no replay on " + what); };
    const full = () => p.evaluate(() => ({ score: document.getElementById("rk-score").value, ink: getComputedStyle(document.getElementById("rk-score")).opacity, cap: getComputedStyle(document.getElementById("rk-cap")).opacity, th: getComputedStyle(document.getElementById("rk-score-u")).opacity, rolling: document.querySelectorAll(".rk-roll, .rk-rolling").length, marks: document.querySelectorAll(".rk-chart [opacity]:not(.rk-whatl)").length }));
    const done = (score) => JSON.stringify({ score, ink: "1", cap: "1", th: "1", rolling: 0, marks: 0 }), ended = () => p.waitForFunction(() => { const l = document.querySelector(".rk-line"); return l && !l.hasAttribute("opacity"); }, null, { timeout: 4000 });
    // one sample a frame, from the first one to the finished picture
    await t.bench(315); await ended(); await p.waitForTimeout(60); eq(JSON.stringify(await full()), done("315"), "ends on the finished picture");
    const film = (await p.evaluate(() => film)), run = film.filter((f) => f.live), up = (k) => run.every((f, i) => !i || f[k] >= run[i - 1][k] - 1e-6);
    ok(run.length > 12, "frames: " + run.length); eq([...new Set(film.map((f) => f.word))].join(), "315lb", "the page only ever holds the real number"); eq(new Set(film.map((f) => f.at)).size, 1, "the unit never moves");
    ok(run[0].th === 0 && up("th") && up("cap") && up("x") && up("fill"), "the unit, the line and YOU only go forward"); ok(run[0].peak > 120 && film.at(-1).peak < 38, "the curve rises from its baseline: " + run[0].peak + " to " + film.at(-1).peak); ok(run.every((f) => Math.abs(f.fill - f.x - 5) < 0.02), "the bright side stays attached to YOU");
    await p.evaluate(() => frames_.splice(0)); await p.fill("#rk-score", "335"); await p.keyboard.press("Enter"); await quiet("an edit"); await p.focus("#rk-range"); await p.keyboard.press("ArrowRight"); await quiet("the slider"); await p.click("#rk-who button:last-child"); await quiet("the second tab"); await p.click("#rk-who button"); await p.setViewportSize({ width: 360, height: 800 }); await quiet("a resize");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.goForward(); await t.results(); await quiet("Forward");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.fill("#value", "225"); await p.click("#rk-submit"); await t.results(); await p.fill("#rk-score", "600"); await p.keyboard.press("Enter"); eq(JSON.stringify(await full()), done("600"), "an edit during it goes straight to the end");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.fill("#value", "225"); await p.click("#rk-submit"); await p.waitForSelector(".rk-roll", { state: "attached" }); await p.focus("#rk-score"); eq(JSON.stringify(await full()), done("225"), "tapping the number while it rolls shows it, ready to edit");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); await p.fill("#value", "225"); await p.click("#rk-submit"); await t.results(); await p.emulateMedia({ reducedMotion: "reduce" }); await p.waitForTimeout(80); eq((await full()).rolling, 0, "turning on reduced motion ends it"); await t.done("reveal");
  },
  async "nobody is ranked on a height they didn't set"() {
    const t = await open(), p = t.page, grey = () => p.evaluate(() => getComputedStyle(document.getElementById("height")).color === "rgb(117, 117, 117)");      // the browser's own placeholder grey, as in the other fields
    await t.start("height"); ok(await grey(), "grey like an example until it's theirs"); await p.click("#sex [data-value=m]"); ok(await grey(), "choosing male doesn't set it"); ok(/not set yet/.test(await p.getAttribute("#height", "aria-valuetext")), "and it is said");
    await p.click("#rk-submit"); eq(await t.error(), "Set your height. If 5'9\" is right, tap it.", "asked for"); eq(await t.view(), "entry", "no result"); eq(await p.getAttribute("#height", "aria-invalid"), "true", "marked"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-hstep")).borderTopWidth), "2px", "the bar is outlined like any field");
    await p.click("#height"); eq([await t.error(), await grey(), await t.text("#height"), await p.getAttribute("#height", "aria-valuetext")].join("|"), "|false|5'9\"|5 feet 9 inches", "a tap says yes"); await p.click("#rk-submit"); await t.results(); eq(await p.inputValue("#rk-score"), "5'9\"", "ranked");
    await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); ok(!await grey(), "still theirs on the way back"); await t.done("height set");
    const u = await open(), q = u.page; await u.start("ffmi"); await q.fill("#value", "180"); await q.click("#sex [data-value=f]"); await q.click("#rk-submit"); eq(await u.error(), "Set your height. If 5'4\" is right, tap it.", "Muscle Mass asks too"); await q.focus("#height"); await q.keyboard.press("Enter"); eq(await u.error(), "", "Enter says yes"); await q.click("#rk-submit"); eq(await u.error(), "Set your body fat. If 28% is right, tap it.", "then body fat"); await q.click("label[for=bf]"); await q.click("#rk-submit"); await u.results(); await u.done("height ffmi");
    const v = await open(), w = v.page; await v.start("height"); await w.click("#sex [data-value=m]"); await w.click(pick("units", "metric")); await w.click("#rk-submit"); eq(await v.error(), "Set your height. If 175 cm is right, tap it.", "in cm"); await w.click(".rk-hb[data-dir='1']"); eq(await v.error(), "", "+ sets it"); await w.click("#rk-submit"); await v.results(); eq(await w.inputValue("#rk-score"), "176", "one up"); await v.done("height cm");
  },
  async "the height buttons stop where the form does"() {
    const t = await open(), p = t.page; await t.start("height");
    for (const units of ["imperial", "metric"]) for (const sex of ["m", "f"]) for (const dir of [-1, 1]) {
      await p.click(pick("units", units)); await p.click(`#sex [data-value=${sex}]`); await p.evaluate((d) => { const b = document.querySelector(`.rk-hb[data-dir="${d}"]`); for (let i = 0; i < 200; i++) b.click(); }, dir);
      const at = await t.text("#height"); await p.click("#rk-submit"); await t.results().catch(() => {}); eq([await t.view(), await t.error()].join(), "results,", at + " is accepted"); if (await t.view() === "results") { await p.click("#rk-change"); await p.waitForFunction(() => document.body.dataset.view === "entry"); }
    }
    await t.done("height ends");
  },
  async "nobody is ranked on a body fat they didn't set"() {
    const start = async (o) => { const t = await open(o), p = t.page; await t.start("ffmi"); await p.click("#sex [data-value=m]"); await p.fill("#value", "180"); await p.click("#height"); return t; };
    const is = (p) => p.evaluate(() => { const b = document.getElementById("bf"), f = b.closest(".field"); return [b.value, document.getElementById("bf-out").textContent, getComputedStyle(document.getElementById("bf-out")).color === "rgb(117, 117, 117)" ? "grey" : "set", b.getAttribute("aria-valuetext"), f.querySelectorAll(".bf-card[aria-pressed=true]").length].join(); });
    const t = await start(), p = t.page; eq(await is(p), "20,20,grey,20%, not set yet,0", "a suggestion, and no picture picked"); await p.click("#rk-submit"); eq(await t.error(), "Set your body fat. If 20% is right, tap it.", "asked for"); eq(await t.view(), "entry", "no result"); eq(await p.getAttribute("#bf", "aria-invalid"), "true", "marked");
    eq(await p.evaluate(() => getComputedStyle(document.getElementById("bf")).borderTopWidth), "0px", "no red box through the slider's end labels"); await p.click("label[for=bf]"); eq(await is(p), "20,20,set,20%,1", "a tap on its number says yes"); eq(await t.error(), "", "and the note goes"); await p.click("#rk-submit"); await t.results(); eq(await p.evaluate(() => BMSaveSource.snapshot().inputs.body_fat), "20", "ranked on it"); await t.done("body fat by tap");
    for (const [how, act, want] of [["Enter", (q) => q.focus("#bf").then(() => q.keyboard.press("Enter")), "20"], ["an arrow key", (q) => q.focus("#bf").then(() => q.keyboard.press("ArrowRight")), "21"], ["a picture", (q) => q.click(".bf-guide summary").then(() => q.click('.bf-card[data-val="15"]')), "15"]]) { const u = await start(), q = u.page; await act(q); eq(await is(q), want + "," + want + ",set," + want + "%,1", how + " sets it"); eq(await u.view(), "entry", how + " doesn't submit"); await q.click("#rk-submit"); await u.results(); await u.done("body fat by " + how); }
    const v = await start({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 600 } } }), w = v.page, cdp = await w.context().newCDPSession(w), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const swipe = async (at, dx, dy) => { await w.evaluate(() => document.getElementById("bf").scrollIntoView({ block: "center" })); await w.waitForTimeout(150); const b = await w.locator("#bf").boundingBox(), x = b.x + b.width * at, y = b.y + b.height / 2, was = await w.evaluate(() => scrollY); await touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", x + dx * i, y + dy * i); await w.waitForTimeout(16); } await touch("touchEnd"); await w.waitForTimeout(250); return await w.evaluate(() => scrollY) - was; };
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
    const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: 390, height: 600 } } }), p = t.page, h = () => p.evaluate(() => document.getElementById("height").textContent + (document.getElementById("height").classList.contains("is-unset") ? " unset" : "")); await t.start("height"); await p.tap("#sex [data-value=m]"); eq(await h(), "5'9\" unset", "a suggestion");
    const cdp = await p.context().newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }), at = async (d) => { const b = await p.locator(`.rk-hb[data-dir="${d}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    for (const d of [1, -1]) { await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100); const [x, y] = await at(d); await touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", x, y - i * 12); await p.waitForTimeout(16); } await touch("touchEnd"); await p.waitForTimeout(150); ok(await p.evaluate(() => scrollY) > 20, "the page scrolled"); eq(await h(), "5'9\" unset", "still nobody's height"); }
    await p.tap(".rk-hb[data-dir='1']"); eq(await h(), "5'10\"", "a tap is one step"); await p.tap(".rk-hb[data-dir='1']"); eq(await h(), "5'11\"", "and the next one"); await p.waitForTimeout(100);
    const [x, y] = await at(-1); await touch("touchStart", x, y); await p.waitForTimeout(900); await touch("touchEnd"); const down = await h(); ok(inches(down) < 69, "holding keeps going: " + down); await p.waitForTimeout(300); eq(await h(), down, "and stops when let go"); await p.tap(".rk-hb[data-dir='1']"); ok(await h() !== down, "the next tap counts"); await t.done("height by thumb");
    const u = await open(), q = u.page, g = () => u.text("#height"); await u.start("height"); await q.click("#sex [data-value=m]"); const b = await q.locator(".rk-hb[data-dir='1']").boundingBox(); await q.mouse.move(b.x + 20, b.y + 20); await q.mouse.down(); await q.mouse.move(b.x + 20, b.y - 80); await q.mouse.up(); eq(await g(), "5'10\"", "a mouse steps on the press"); await q.focus(".rk-hb[data-dir='1']"); await q.keyboard.press("Enter"); eq(await g(), "5'11\"", "dragged off, the next key press still counts");
    const v = await q.locator("#height").boundingBox(); await q.reload(); await u.start("height"); await q.waitForFunction(() => !document.body.classList.contains("rk-hush")); await q.mouse.click(v.x + v.width / 2, (await q.locator(".rk-hstep").boundingBox()).y + 4); eq(await q.evaluate(() => document.getElementById("height").classList.contains("is-unset")), false, "a tap anywhere in the bar's height says yes"); await u.done("height by mouse");
  },
  async "an untouched What If goes along with an edited result, on one side of YOU"() {
    const t = await open({ context: { reducedMotion: "no-preference" } }), p = t.page; await t.bench(225); await p.waitForTimeout(1800);
    for (const to of ["185", "245", "150"]) {
      await p.evaluate(() => { window.film = []; let n = 0; const go = () => { const q = +document.querySelector(".rk-sq").getAttribute("x") + 5, l = document.querySelector(".rk-whatl"), lead = document.querySelector(".rk-lead").getAttribute("d").match(/^M([\d.]+)/), r = document.querySelector(".rk-dia").getAttribute("d").match(/l([\d.]+)/); film.push([+l.getAttribute("x") - q, Math.abs(lead[1] - q), +r[1]]); if (n++ < 60) requestAnimationFrame(go); }; go(); });
      await p.fill("#rk-score", to); await p.waitForFunction(() => film.length > 60); const f = await p.evaluate(() => film);
      ok(f.every((x) => x[0] > 0 && x[1] < 1 && x[2] < 0.01), "to " + to + ": the label stays on its side, its line on YOU and no diamond shows: " + JSON.stringify(f.find((x) => !(x[0] > 0 && x[1] < 1 && x[2] < 0.01)))); }
    // a number that can't be ranked has no share beside it
    await p.fill("#rk-score", "9999"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-best")).visibility), "hidden", "no share beside 9999"); await p.keyboard.press("Tab"); eq(await p.evaluate(() => getComputedStyle(document.querySelector(".rk-best")).visibility) + await p.inputValue("#rk-score"), "visible225", "back with the result they had");
    // few steps: the marker clear of YOU on the left, still their number
    await p.setViewportSize({ width: 1280, height: 900 }); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(500); await t.start("pull_ups"); await p.fill("#value", "2"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); await p.waitForTimeout(1800);
    const s = await p.evaluate(async () => { const g = document.getElementById("rk-range"); g.value = +g.value - 0.03; g.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 400)); const l = document.querySelector(".rk-whatl"); return [l.textContent, +l.getAttribute("x") + l.textContent.length * 3.6 < +document.querySelector(".rk-sq").getAttribute("x")].join(); });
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
      await cp.goto(URL_ + "?corner" + lb); await cp.clock.runFor(2500); await cp.evaluate(() => { document.querySelector("[data-test=squat]").click(); document.getElementById("rk-go").click(); }); await cp.clock.runFor(1500); await cp.waitForFunction(() => document.getElementById("rk-how").dataset.test === "squat");
      await cp.evaluate((lb) => { const e = document.getElementById("value"); e.value = lb; e.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#sex [data-value=m]").click(); document.getElementById("rk-submit").click(); }, lb); for (let i = 0; i < 40 && !await cp.locator(".rk-roll").count(); i++) { await cp.waitForTimeout(25); await cp.clock.runFor(16); }
      const seen = []; for (let i = 0; i < 160; i++) { const n = await cp.evaluate(() => { const r = document.querySelector(".rk-best .rk-roll"); return r && [...r.children].filter((k) => +k.style.opacity > 0.05).map((k) => [...k.lastChild.children].filter((x) => x.style.visibility !== "hidden").sort((a, b) => b.style.opacity - a.style.opacity)[0].dataset.n).join(""); }); if (n) seen.push(parseFloat(n)); else if (seen.length) break; await cp.clock.runFor(16); }
      const end = parseFloat(await c.text("#rk-pct")), up = word !== "Top"; eq(await c.text("#rk-best-k"), word, lb + " word"); eq(String(end).replace(/\..*/, "").length, share, lb + " digits: " + end); ok(seen.length > 20 && Math.floor(seen[0]) === (up ? 0 : 99) && seen.every((n, i) => !i || (up ? n >= seen[i - 1] : n <= seen[i - 1])) && Math.abs(seen.at(-1) - end) < 1e-9, lb + " " + word + ": " + [...new Set(seen)].join(" ") + " then " + end); }
    await c.done("the corner's count");
    // the last rolling picture and the real field are the same picture, whatever is in it
    const u = await open({ context: { reducedMotion: "no-preference", deviceScaleFactor: 2 } }), q = u.page; await q.clock.install();
    for (const [id, fill, want] of [["bench_press", { "#value": "315" }, "315"], ["run_5k", { "#t-m": "65", "#t-s": "36" }, "1:05:36"], ["height", {}, null], ["arm_circumference", { "#value": "14.7" }, "14.7"]]) {
      await q.goto(URL_ + "?" + id); await q.clock.runFor(2500); await q.evaluate((id) => document.getElementById("rk-tab-" + RankTests.BY_ID[id].cat).click(), id); await q.clock.runFor(400); await q.evaluate((id) => { document.querySelector("[data-test=" + id + "]").click(); document.getElementById("rk-go").click(); }, id); await q.clock.runFor(1500); await q.waitForFunction((id) => document.getElementById("rk-how").dataset.test === id, id);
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
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(100); await t.start("waist_circumference"); await p.fill("#value", "36"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
    for (const width of [320, 390]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150); const o = await p.evaluate(() => { const l = document.getElementById("rk-then"), g = document.getElementById("rk-range"), z = new Set(); let over = 0; for (let f = 0; f <= 1; f += 0.02) { g.value = f; g.dispatchEvent(new Event("input", { bubbles: true })); z.add(l.style.fontSize); over = Math.max(over, l.offsetWidth - l.parentNode.clientWidth); } return [[...z].join("/"), over]; }); ok(!/\//.test(o[0]) && parseFloat(o[0]) >= 14 && o[1] <= 0, "one size at " + width + ": " + o); }
    await t.done("typing and size");
  },
  async "the result is the biggest number and everything fits, at both extremes"() {
    const t = await open(), p = t.page, L = [["bench_press", { "#value": "785" }, "m"], ["run_5k", { "#t-m": "12", "#t-s": "40" }, "m"], ["run_5k", { "#t-m": "75", "#t-s": "10" }, "f"], ["resting_heart_rate", { "#value": "40" }, "m"]];
    for (const [id, f, sex] of L) { await t.start(id); for (const k in f) await p.fill(k, f[k]); await p.click(`#sex [data-value=${sex}]`); await p.click("#rk-submit"); await t.results();
      for (const width of [320, 390, 1280]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150);
        const m = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), z = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize), a = r(".rk-num"), c = r(".rk-card"), l = r("#rk-then"), i = r(".rk-if"); return { inside: c.right - a.right, size: z("#rk-score"), gap: r(".rk-best").left - a.right, end: c.right - r("#rk-pct").right, line: Math.min(l.left - i.left, i.right - l.right), over: document.documentElement.scrollWidth - innerWidth, off: (() => { const f = r(".rk-field"), n = r("#rk-what"), u = r("#rk-what-u"); return Math.abs((n.left - f.left) - (f.right - (u.width ? u.right : n.right))); })() }; });
        ok(m.off <= 2.5 && m.inside >= 16 && m.size === 50 && m.gap >= 14 && m.end >= 14 && m.end <= 20 && m.line >= 6 && m.over <= 0, id + " at " + width + ": " + JSON.stringify(m)); }
      await p.setViewportSize({ width: 390, height: 844 }); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(100); }
    await t.start("height"); await tall(p, "5'10"); await p.click("#rk-submit"); await t.results(); await p.addStyleTag({ content: "html body.clean.rank main #rk-score { font-size: calc(var(--size, 50px) * 2) !important; }" }); await p.setViewportSize({ width: 389, height: 844 }); await p.waitForTimeout(150); const big = await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById("rk-score")).fontSize)); ok(big > 50 && big <= 72, "very large phone text: bigger, but never cut off: " + big);
    await t.done("extremes");
  },
  async "tabs are even, the caption fits, and zero reps sits at the slider's end"() {
    const t = await open(), p = t.page; await p.goto(URL_);
    for (const width of [390, 320]) { await p.setViewportSize({ width, height: 844 }); ok(await p.locator(".rk-tabs[role=tablist] .rk-tab").evaluateAll((l) => Math.max(...l.map((b) => b.offsetWidth)) - Math.min(...l.map((b) => b.offsetWidth)) <= 1 && l.every((b) => b.scrollWidth <= b.clientWidth)), "tabs at " + width); }
    await p.setViewportSize({ width: 390, height: 844 }); eq(await t.text("#rk-lede"), "Find out how many people you beat.", "the pitch");
    await t.start("run_5k"); await p.fill("#t-m", "28"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results();
    ok(/^FASTER THAN \d+% OF (WO)?MEN WHO RUN$/.test(await t.text("#rk-cap")), "caption: " + await t.text("#rk-cap")); ok(await p.evaluate(() => document.querySelector(".rk-cap").offsetHeight) <= 24, "one line at 390");
    await p.setViewportSize({ width: 320, height: 640 }); await p.waitForFunction(() => document.querySelector(".rk-chart svg").getBoundingClientRect().width < 300); ok(await p.evaluate(() => { const c = document.querySelector(".rk-cap"); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= innerWidth; }), "one line at 320"); ok(await p.evaluate(() => document.querySelector(".rk-cap").offsetHeight) <= 24, "still one"); await p.setViewportSize({ width: 390, height: 844 });
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(550);
    await p.click("#rk-tab-strength"); await p.click("[data-test=pull_ups]"); await p.click("#rk-go"); await p.click("#sex [data-value=m]"); await p.waitForFunction(() => !document.getElementById("rk-how").hidden, null, { timeout: 5000 });      // female was remembered and has no pull-up group: the how-to returns with male
    await p.fill("#value", "4"); await p.click("#rk-submit"); await t.results(); await p.focus("#rk-range"); await p.keyboard.press("Home");
    eq(await p.inputValue("#rk-what") + " " + await p.inputValue("#rk-range"), "0 0", "Home is zero reps, at the very left"); await p.keyboard.press("ArrowRight"); eq(await p.inputValue("#rk-what"), "1", "and one step is one rep"); await t.done("tabs and caption");
  },
  async "joke entries, zero reps, and long captions still draw properly"() {
    const init = () => { const f = CanvasRenderingContext2D.prototype.fillText; window.caps = []; CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { if (y > 1060 && y < 1180 && x < 200) caps.push([s, parseInt(this.font), x + this.measureText(s).width]); return f.apply(this, arguments); }; navigator.canShare = undefined; };
    const t = await open({ init }), p = t.page; await p.goto(URL_);
    const top = await p.evaluate(async () => { const T = RankTests, E = BodymathRank, refs = E.load(await (await fetch("data/push_ups.json")).json()); return Object.values(refs).map((ref) => { const v = 10507, m = RankChart.plan({ ref, ax: T.axis(T.BY_ID.push_ups, ref, "reps", [v]), unitToStored: (x) => E.convert(x, "reps", ref.unit), you: v, what: null }, 324); return Math.min(...m.curve.match(/ [\d.]+/g).map(Number)); }); });
    ok(top.every((y) => Math.abs(y - 37.7) < 0.1), "10,507 push-ups keep the hill's full height: " + top);
    await t.start("pull_ups"); await p.fill("#value", "0"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await p.locator('.rk-chart [fill="url(#rk-l)"]').count(), 0, "zero reps beats nobody, so nothing is bright"); await p.click("#rk-method"); ok(/same result as you\. Nobody got a lower one/.test(await t.text("#rk-sheet")), "and the method says what the number means"); await p.keyboard.press("Escape");
    await p.fill("#rk-score", "5"); await p.keyboard.press("Enter"); eq(await p.locator('.rk-chart [fill="url(#rk-l)"]').count(), 1, "five does");
    await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(550);
    await t.start("vo2_max"); await p.fill("#value", "45"); await p.click("#sex [data-value=f]"); await p.click("#rk-submit"); await t.results(); await p.evaluate(() => { caps.length = 0; }); await p.click("#rk-share"); await p.waitForSelector(".rk-dl");
    const c_end = (c) => c[2], caps = await p.evaluate(() => window.caps); ok(caps.length === 1 && caps[0][1] >= 38 && c_end(caps[0]) < 1080 - 48 - 30, "a long caption stays on one readable row: " + JSON.stringify(caps));
    await p.keyboard.press("Escape"); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(550);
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
  async "the share image's footer never prints over itself"() {
    const init = () => { const f = CanvasRenderingContext2D.prototype.fillText; window.words = []; CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { if (y === 1290) words.push([s, this.textAlign, x, this.measureText(s).width]); return f.apply(this, arguments); }; navigator.canShare = undefined; };
    const t = await open({ init }), p = t.page;
    for (const [id, v] of [["run_5k", 26], ["one_mile", 7], ["vo2_max", 45], ["push_ups", 30], ["bench_press", 135]]) {
      await t.start(id); if (await p.isVisible("#t-m")) await p.fill("#t-m", String(v)); else await p.fill("#value", String(v)); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results();
      await p.evaluate(() => { words.length = 0; }); await p.click("#rk-share"); await p.waitForSelector(".rk-dl"); const [l, r] = await p.evaluate(() => words); ok(l[2] + l[3] + 12 < r[2] - r[3], id + ": " + l[0] + " ends " + Math.round(l[2] + l[3]) + ", " + r[0] + " starts " + Math.round(r[2] - r[3]));
      await p.keyboard.press("Escape"); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(550);
    }
    await t.done("share footer");
  },
  async "wording, one-line hints, and long names on the profile"() {
    const t = await open({ signedIn: true }), p = t.page; await p.goto(URL_);
    ok(!/Measure|barefoot|any weight for/i.test(await p.locator("#rk-picker").innerText()), "no how-to on the picker"); await p.click("#rk-tab-body"); await p.click("[data-test=height]"); ok(!/barefoot/.test(await p.locator("main").innerText()), "not for height either, until it is opened"); await p.click("#rk-go"); await p.waitForFunction(() => document.body.dataset.view === "entry"); ok(/barefoot/.test(await p.locator("main").innerText()), "there it is"); await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(500);
    await t.start("one_mile"); eq(await p.getAttribute("#t-s", "placeholder"), "00", "seconds left empty count as none, so the hint may not say 30"); ok(/Walking part/.test(await t.text("#rk-how")), "walkers count too"); await p.fill("#t-m", "9"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await t.text("#rk-live"), "", "nothing left over for screen readers"); await p.click(".rk-back"); await p.waitForTimeout(600);
    await t.start("deadlift"); await p.fill("#value", "155"); await p.click("#rk-submit"); await t.results(); ok(/Deadlift score/.test(await p.getAttribute("#rk-score", "aria-label")), "the score field has a name"); await p.click(".rk-back"); await p.waitForTimeout(600);
    await t.start("waist_circumference"); await p.fill("#value", "34"); await p.click("#rk-submit"); await t.results(); await p.waitForFunction(() => window.BMAuth && BMAuth.user()); await p.click("#rk-save"); await p.waitForFunction(() => document.getElementById("rk-save").dataset.state === "saved");
    for (const width of [390, 320]) { await p.setViewportSize({ width, height: 844 }); await p.goto(BASE + "/profile/"); await p.waitForSelector(".pf-extra"); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "profile fits at " + width); await p.click("[data-hist='x:rank']"); await p.waitForSelector(".pf-long .pf-v"); ok(await p.locator(".pf-long .pf-v").evaluate((e) => e.getBoundingClientRect().height < 80 && e.scrollWidth <= e.clientWidth + 1), "history reads in whole words at " + width); }
    await t.done("wording");
  },
  async "lifters or runners first, then everyone on a tab"() {
    const t = await open(), p = t.page, on = () => p.$$eval("#rk-who button", (b) => b.map((x) => x.textContent + ":" + x.getAttribute("aria-pressed")).join(" ")), pct = async () => +(await t.text("#rk-cap")).match(/\d+/)[0];
    const back = async () => { await p.click(".rk-back"); await p.waitForFunction(() => document.body.dataset.view === "picker"); await p.waitForTimeout(550); };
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
    for (const [among, want] of [["lifters", "Vs lifters:true Vs gen pop:false"], ["", "Vs lifters:false Vs gen pop:true"], [undefined, "Vs lifters:false Vs gen pop:true"]]) { await p.evaluate((a) => BMSaveSource.resume({ test: "bench_press", units: "imperial", sex: "f", value: "95 lb", reps: "1", among: a }).then(() => document.getElementById("form").requestSubmit()), among); await p.waitForFunction(() => document.body.dataset.view === "results" && /Bench/.test(document.getElementById("rk-title").textContent)); eq(await on(), want, "comes back to " + (among || "everyone")); await back(); }
    await p.evaluate(() => BMSaveSource.resume({ test: "bench_press", units: "imperial", sex: "f", value: "95 lb", reps: "1", among: "" })); await p.waitForFunction(() => document.body.dataset.view === "entry"); await back(); await t.start("deadlift"); await p.fill("#value", "225"); await p.click("#sex [data-value=m]"); await p.click("#rk-submit"); await t.results(); eq(await on(), "Vs lifters:true Vs gen pop:false", "another test opens on lifters");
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
      const b = await p.locator("#rk-change").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.touchscreen.tap(x, y); await p.waitForTimeout(300); await p.touchscreen.tap(x, y); await p.waitForTimeout(700); eq([new URL(p.url()).pathname, await t.view()].join(), "/where-do-you-rank/,entry", "nor a link in the footer"); await t.done("double tap by the footer"); }
  },
  async "a double tap on the test's name, and Back and Forward to a result, change nothing"() {
    const on = (p) => p.evaluate(() => [document.querySelector("#rk-who [aria-pressed=true]").textContent, document.querySelector("#rk-stack-who [aria-pressed=true]").textContent].join());
    for (const [w, h] of [[844, 390], [375, 553], [390, 844]]) for (const gap of [120, 250, 400]) { const t = await open({ context: { hasTouch: true, isMobile: true, viewport: { width: w, height: h } } }), p = t.page; await t.start("bench_press"); await p.waitForFunction(() => !document.body.classList.contains("rk-hush"));
      const b = await p.locator("#rk-pick").boundingBox(); for (let i = 0; i < 2; i++) { await p.touchscreen.tap(w / 2, b.y + b.height / 2); await p.waitForTimeout(gap); } await p.waitForTimeout(700); eq(await t.text("#rk-title"), "Bench Press", `a double tap on the test's name doesn't switch tests, ${w}x${h}, ${gap} ms`); await t.done("double tap on the name"); }
    const t = await open(), p = t.page, pop = () => p.click("#rk-who button:last-child"), entry = () => p.waitForFunction(() => document.body.dataset.view === "entry"); await t.bench(225); await pop(); await p.click("#rk-change"); await entry(); await p.click("#rk-submit"); await t.results(); eq(await on(p), "Vs lifters,Vs lifters", "changed details");
    await pop(); await p.goBack(); await entry(); await p.goForward(); await t.results(); eq(await on(p), "Vs lifters,Vs lifters", "Forward to it"); ok(/WHO LIFT|who lift/.test(await t.text("#rk-cap")), "and the line under the graph agrees"); await pop(); await t.to("squat"); await p.goBack(); await t.results(); eq(await on(p), "Vs lifters,Vs lifters", "Back to it"); await t.done("ways in");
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
