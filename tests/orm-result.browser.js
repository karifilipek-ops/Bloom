// 1-Rep Max's graph, in the page under "Your results" (assets/js/orm-result.mjs, rep-chart.mjs): what it says, its playback, picking a rep, sizes, and Save.
// Supabase is replaced by a local stand-in, as in save-consistency.browser.js: nothing goes to production. Run: node tests/orm-result.browser.js
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765", PAGE = "/1-rep-max-calculator/";
const SB = "https://bmsave.supabase.co", KEY = "sb-bmsave-auth-token", PROD = "ibuoklisbfeomrtjedui.supabase.co", UID = "11111111-2222-3333-4444-555555555555";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), t0 = Math.floor(Date.now() / 1000);
const session = { access_token: b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: t0 + 3600, iat: t0, role: "authenticated", aud: "authenticated" }) + ".sig", refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: t0 + 3600,
  user: { id: UID, aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { given_name: "Test" }, created_at: new Date().toISOString() } };
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : `: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`));
let browser;
async function open(o = {}) {
  const w = o.w || 390, phone = w < 600 || o.h < 500, ctx = await browser.newContext({ viewport: { width: w, height: o.h || 844 }, hasTouch: phone, isMobile: phone, reducedMotion: o.calm ? "reduce" : "no-preference" }), posts = [], errors = [], prod = [];
  let failing = o.failing || 0;
  ctx.on("request", (q) => { if (q.url().includes(PROD)) prod.push(q.url()); });
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.BM_HABITS_ENV={enabled:true,supabaseUrl:"' + SB + '",supabaseKey:"k"};' }));
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.posthog={init(){},register(){},capture(){},identify(){},reset(){},get_distinct_id(){return 'a'}};" }));
  await ctx.route(SB + "/**", async (route) => {
    const r = route.request(), u = r.url(), json = (s, d) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(d) });
    if (u.includes("/auth/v1/user")) return json(200, session.user);
    if (u.includes("/auth/v1/token")) return json(200, session);
    if (u.includes("/rest/v1/rpc/member_me")) return json(200, { member: true, tester: true });
    if (u.includes("/rest/v1/saved_results") && r.method() === "POST") { await new Promise((z) => setTimeout(z, 250)); if (failing-- > 0) return json(500, { message: "down" }); posts.push(JSON.parse(r.postData() || "[]")); return route.fulfill({ status: 201, body: "" }); }
    if (u.includes("/rest/v1/health_consents")) return json(200, [{ user_id: UID, version: require("./members-harness").POLICY_VERSION }]);
    return u.includes("/rest/v1/") ? json(200, []) : route.fulfill({ status: 404, body: "" });
  });
  await ctx.addInitScript(({ s, key, on }) => {
    window.__BM_ANALYTICS_TEST = true; if (on) localStorage.setItem(key, JSON.stringify(s));
    // every fresh drawing of the chart's panel, to count playbacks and see what is drawn
    window.DRAWS = []; const f = CanvasRenderingContext2D.prototype.setTransform; CanvasRenderingContext2D.prototype.setTransform = function () { if (this.canvas.id === "orm-chart") DRAWS.push(performance.now()); return f.apply(this, arguments); };
  }, { s: session, key: KEY, on: !!o.signedIn });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); await p.goto(BASE + PAGE); await p.waitForTimeout(1300);
  p.done = async (name) => { ok(!errors.length && !prod.length, `${name}: no page errors, nothing sent to production ${errors.concat(prod).join("; ")}`); await ctx.close(); }; p.posts = posts; return p;
}
const lift = async (p, l, w, r, u) => { if (u) await p.click(`[data-name=units] [data-value=${u}]`); await p.click(`[data-name=lift] [data-value=${l}]`);
  await p.evaluate(([w, r]) => { const b = document.getElementById("weight"); b.value = w; b.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector(`#reps [data-value="${r}"]`).click(); }, [w, r]); };
const go = (p) => p.click("#form [type=submit]"), REST = 2700;
const up = (p) => p.isVisible("#orm-chart"), inView = (p, s) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, s);
const says = (p) => p.evaluate(() => ["orm-name", "orm-set", "orm-est"].map((i) => document.getElementById(i).textContent).concat(document.getElementById("orm-chart").getAttribute("aria-valuetext")));
const rep = (p) => p.evaluate(() => +document.getElementById("orm-chart").getAttribute("aria-valuenow"));
const picture = (p) => p.evaluate(() => document.getElementById("orm-chart").toDataURL());
const spot = async (p, n) => { const c = await p.locator("#orm-chart").boundingBox(), u = c.width / 368; return [c.x + (73 + 24 * (n - 1)) * u, c.y + 180 * u]; };

const TESTS = {
  async "what it says"() {
    const p = await open(); eq(await up(p), false, "no graph before a result");
    await go(p); await p.waitForTimeout(300); eq(await up(p), false, "a missing answer is still asked for, with no graph");
    for (const [l, w, r, u, want] of [["bench", "225", "5", "imperial", ["Bench Press", "225 lb x 5", "253 lb", "1 rep: 253 lb, 100% of your one-rep max"]], ["squat", "315", "1", "imperial", ["Squat", "315 lb x 1", "315 lb", "1 rep: 315 lb, 100% of your one-rep max"]],
      ["deadlift", "102.1", "10", "metric", ["Deadlift", "102.1 kg x 10", "136 kg", "1 rep: 136 kg, 100% of your one-rep max"]], ["other", "1450.25", "10", "imperial", ["Your Lift", "1,450.25 lb x 10", "1,934 lb", "1 rep: 1,934 lb, 100% of your one-rep max"]]]) {
      await lift(p, l, w, r, u); await go(p); await p.waitForTimeout(620); eq(await says(p), want, `${l} ${w} x ${r} ${u}`);
      // every rep's weight is the one in the table under it, and the summary doesn't move
      const both = await p.evaluate(async () => { const c = document.getElementById("orm-chart"), a = []; c.focus(); c.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); for (let i = 0; i < 12; i++) { a.push(c.getAttribute("aria-valuetext").replace(/^\d+ reps?: | of.*/g, "").replace(", ", " ")); c.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); }
        return [a, [...document.querySelectorAll("#r-table tr")].slice(0, 12).map((t) => t.cells[0].textContent + " " + t.cells[2].textContent)]; });
      eq(both[0], both[1], `${l}: all 12 reps match the table`); eq((await says(p)).slice(0, 3), want.slice(0, 3), `${l}: your set and your 1RM stay put while a rep is picked`);
      ok(await p.evaluate(() => [...document.querySelectorAll(".orm-two dd")].every((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right <= e.parentNode.getBoundingClientRect().right - 6; })), `${l}: the summary fits its cards`);
    } eq(await p.locator("dialog[open]").count(), 0, "it is part of the page, not a sheet over it"); eq(await p.evaluate(() => [...document.querySelectorAll("#results > h2, #lvl > h2")].map((h) => h.textContent).slice(0, 2).concat(!!(document.querySelector(".orm").compareDocumentPosition(document.getElementById("lvl")) & 4))), ["Your results", "How strong is that?", true], "under Your results, before How strong is that?"); await p.done("words"); },
  async "one playback for each result"() {
    const p = await open(); await lift(p, "bench", "260", "6"); await p.evaluate(() => { DRAWS.length = 0; }); await go(p); await p.waitForTimeout(REST); const n = await p.evaluate(() => DRAWS.length), last = await picture(p);
    ok(n > 25, `it plays (${n} drawings)`); await p.waitForTimeout(500); eq(await p.evaluate(() => DRAWS.length), n, "and then rests: nothing is drawn any more");
    await p.setViewportSize({ width: 360, height: 780 }); await p.waitForTimeout(300); ok(await p.evaluate((n) => DRAWS.length - n, n) === 0 && await picture(p) === last, "a turn of the phone doesn't play it again");
    ok(await inView(p, ".orm"), "the graph and its cards are in view"); await lift(p, "squat", "260", "6"); await go(p); await p.waitForTimeout(700); await lift(p, "bench", "260", "6"); ok(!await up(p), "another answer clears it, halfway too");
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(1800); await p.evaluate(() => { DRAWS.length = 0; window.TOPS = []; const a = () => { TOPS.push([performance.now(), scrollY]); requestAnimationFrame(a); }; a(); }); await go(p); await p.waitForTimeout(REST);
    ok(await p.evaluate(() => { const end = TOPS[TOPS.length - 1][1], there = TOPS.find((x) => x[1] === end)[0]; return DRAWS.filter((x) => x < there).length <= 2 && DRAWS.filter((x) => x > there).length > 25; }), "it waits for the page to arrive, then plays");
    await go(p); await p.waitForTimeout(REST); ok(await picture(p) === last, "the same set calculated again ends on the same picture"); await p.done("playback"); },
  async "picking a rep: touch, mouse, keys"() {
    let p = await open(); await lift(p, "bench", "260", "6"); await go(p); await p.waitForTimeout(620);      // still playing
    const cdp = await p.context().newCDPSession(p), t = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }] });
    await p.touchscreen.tap(...await spot(p, 4)); await p.waitForTimeout(120); eq(await rep(p), 4, "a tap while it plays picks that rep"); const four = await picture(p); await p.waitForTimeout(1200); ok(await picture(p) === four, "and finishes the playback at once");
    for (let n = 1; n <= 12; n++) { await p.touchscreen.tap(...await spot(p, n)); await p.waitForTimeout(30); if (await rep(p) !== n) ok(false, "tap " + n + " picked " + await rep(p)); } ok(true, "each of the 12 columns can be tapped");
    let [x, y] = await spot(p, 2), [x9] = await spot(p, 9); await t("touchStart", x, y); for (let i = 1; i <= 10; i++) await t("touchMove", x + (x9 - x) * i / 10, y + 3); await p.waitForTimeout(80); eq(await rep(p), 9, "a finger slides along the reps"); await t("touchMove", 389, y); await p.waitForTimeout(80); eq(await rep(p), 12, "past the end it stays on 12"); await t("touchEnd");
    [x, y] = await spot(p, 3); await t("touchStart", x, y); for (let i = 1; i <= 8; i++) await t("touchMove", x + 2, y - 12 * i); await t("touchEnd"); await p.waitForTimeout(80); ok([3, 12].includes(await rep(p)), "up and down is not a slide"); await p.done("touch");
    p = await open({ w: 1280, h: 900 }); await lift(p, "bench", "260", "6"); await go(p); await p.waitForTimeout(REST); [x, y] = await spot(p, 5); await p.mouse.move(x, y); await p.mouse.down(); eq(await rep(p), 5, "the mouse picks on the press"); [x] = await spot(p, 8); await p.mouse.move(x, y, { steps: 5 }); eq(await rep(p), 8, "and drags"); await p.mouse.up();
    [x] = await spot(p, 2); await p.mouse.move(x, y); eq(await rep(p), 8, "a mouse passing over picks nothing"); const c = await p.locator("#orm-chart").boundingBox(); await p.mouse.click(c.x + 60, c.y + 20); eq(await rep(p), 8, "a click on the big number picks nothing");
    await p.focus("#orm-chart"); for (const [key, want] of [["Home", 1], ["ArrowLeft", 1], ["ArrowRight", 2], ["ArrowUp", 3], ["End", 12], ["ArrowRight", 12], ["ArrowDown", 11]]) { await p.keyboard.press(key); eq(await rep(p), want, "key " + key); } await p.done("mouse and keys"); },
  async "put back"() { const p = await open(); await lift(p, "bench", "260", "6"); await go(p); await p.waitForTimeout(REST); const last = await picture(p), len = await p.evaluate(() => history.length);
    await p.reload(); await p.waitForTimeout(1400); ok(await up(p) && await picture(p) === last && await p.evaluate(() => DRAWS.length) <= 2, "a reload puts the finished graph back, without playing it"); eq((await says(p))[1], "260 lb x 6", "with its set"); eq(await p.evaluate(() => history.length), len, "and nothing is added to the history"); await p.done("put back"); },
  async "a double tap on Calculate"() { for (const [w, h] of [[390, 420], [390, 844], [844, 390]]) for (const gap of [150, 300, 420]) { const p = await open({ w, h }); await lift(p, "bench", "185", "5"); await p.evaluate(() => document.querySelector("#form [type=submit]").scrollIntoView({ block: "center" })); await p.waitForTimeout(500); const b = await p.locator("#form [type=submit]").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.touchscreen.tap(x, y); await p.waitForTimeout(gap); await p.touchscreen.tap(x, y); await p.waitForTimeout(400); eq([await up(p), await rep(p), (await says(p))[2]], [true, 1, "208 lb"], `${w} x ${h}, ${gap} ms apart: still the one-rep max`); await p.context().close(); } },
  async "a double tap on See my level, and on Change"() { for (const calm of [false, true]) for (const [h, gap] of [[844, 150], [844, 300], [420, 150], [420, 300]]) { const p = await open({ h, calm }), t = `${calm ? "less motion, " : ""}${h} tall, ${gap} ms apart: `; await lift(p, "bench", "185", "5"); await go(p); await p.waitForTimeout(1500);
      await p.click("#sex [data-value=m]"); await p.click("#you-dial [data-part=number]"); await p.click("#you-dial [data-part=reps]");
      const twice = async (s) => { await p.locator(s).evaluate((e) => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(700); const b = await p.locator(s).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.touchscreen.tap(x, y); await p.waitForTimeout(gap); await p.touchscreen.tap(x, y); await p.waitForTimeout(700); };
      await twice("#lvl-go"); eq([await p.isVisible("#lvl-out"), await p.locator("#lvl details[open]").count()], [true, 0], t + "the level, and nothing else opened"); await p.click("#lvl summary >> nth=0"); eq(await p.locator("#lvl details[open]").count(), 1, t + "which still opens when asked"); await p.click("#lvl summary >> nth=0");
      await twice("#lvl-edit"); eq([await p.isVisible("#lvl-ask"), await p.inputValue("#bw"), await p.evaluate(() => document.getElementById("age").value)], [true, "180", "30"], t + "Change changes nothing by itself"); await p.context().close(); } },
  async "with less motion"() { const p = await open({ calm: true }); await lift(p, "bench", "260", "6"); await p.evaluate(() => { DRAWS.length = 0; }); await go(p); await p.waitForTimeout(150); const a = await picture(p), n = await p.evaluate(() => DRAWS.length); await p.waitForTimeout(600); ok(n >= 1 && n <= 2 && a === await picture(p), "the finished graph is there at once"); await p.done("less motion"); },
  async "every size"() { for (const [w, h] of [[320, 568], [360, 740], [375, 667], [390, 844], [430, 932], [844, 390], [1280, 900]]) { const p = await open({ w, h, calm: true }); await lift(p, "bench", "260", "6"); await go(p); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(), o = b(".orm"), c = b("#orm-chart"), two = b(".orm-two"), res = b("#results"); return { page: document.documentElement.scrollWidth - innerWidth, in: c.left >= res.left && Math.max(c.right, two.right) <= res.right, all: o.top >= 0 && o.bottom <= innerHeight, shape: c.width / c.height, beside: two.left > c.right }; });
    ok(r.page <= 0 && r.in && Math.abs(r.shape - 368 / 281) < 0.01, `${w} x ${h}: inside its section, the graph in shape ${JSON.stringify(r)}`); if (h > 500) ok(r.all, `${w} x ${h}: the graph and its cards show without scrolling`); eq(r.beside, w > 700, `${w}: the cards stand ${w > 700 ? "beside" : "under"} the graph`); await p.done(w + " wide"); } },
  async "Save"() {      // the page's own card, as on every calculator
    const p = await open({ signedIn: true }); await lift(p, "bench", "225", "5"); await go(p); await p.waitForTimeout(REST); await p.touchscreen.tap(...await spot(p, 8)); eq(await p.locator("#results :is(button, a):visible").filter({ hasText: /^\s*save/i }).count(), 1, "one Save, not two"); await p.click('.bm-save [data-act="save"]'); await p.waitForTimeout(900);
    const row = p.posts[0] && p.posts[0][0]; ok(p.posts.length === 1 && row.calculator === "one_rep_max" && row.inputs.weight === 225 && String(row.inputs.reps) === "5" && row.inputs.lift === "bench" && row.results.r_1rm.startsWith("253"), "what is saved is the set, not the rep picked: " + JSON.stringify(row && [row.inputs, row.results])); await p.done("save"); },
};
(async () => { browser = await chromium.launch(); const only = process.argv[2]; for (const [n, f] of Object.entries(TESTS)) { if (only && !n.includes(only)) continue; console.log(n); try { await f(); } catch (e) { ok(false, n + ": " + e.stack.split("\n").slice(0, 4).join(" ")); } } await browser.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
