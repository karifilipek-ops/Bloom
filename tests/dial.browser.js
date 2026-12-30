// Browser test: the rulers on 1-Rep Max and Muscle Gain Potential, worked by hand: dragged, tapped, typed in, by keyboard, across units, after an
// error, after Back, and with a thumb that only meant to scroll. (The rank tool's ruler has its own tests in where-do-you-rank.browser.js.)
//   npm ci, then node tests/dial.browser.js [part of a case's name]
const { chromium } = require("playwright"), { shut } = require("./lib/orm-sheet.js");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b)));
const MAX = "1-rep-max-calculator", MUSCLE = "muscle-gain-potential-calculator", IDS = { [MAX]: ["set"], [MUSCLE]: ["height", "wrist", "ankle", "tbf", "years"] };
let browser;
async function open(dir, o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 390, height: 844 }, hasTouch: !o.wide, isMobile: !o.wide, reducedMotion: o.motion ? "no-preference" : "reduce" }), p = await ctx.newPage(); ctx.setDefaultTimeout(6000);
  await ctx.route("**/*", async (r) => { const u = new URL(r.request().url()), f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : ""); if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort(); await (fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" })); });
  p.on("pageerror", (e) => ok(false, dir + ": " + e.message)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load|ERR_/.test(m.text())) ok(false, dir + ": " + m.text()); });
  await p.addInitScript((iphone) => { window.buzz = 0; if (!iphone) return Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => { buzz++; return true; } }); delete Navigator.prototype.vibrate; Object.defineProperty(HTMLInputElement.prototype, "switch", { configurable: true, get() { return this.hasAttribute("switch"); } }); }, !!o.iphone);
  await p.goto(BASE + "/" + dir + "/"); await p.waitForTimeout(o.motion ? 1500 : 700);
  const s = o.wide ? null : await ctx.newCDPSession(p), sel = (id, part) => `#${id}-dial [data-part="${part}"]`;
  const at = async (id, part = "weight") => { await p.locator(sel(id, part)).evaluate((e) => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(80); const b = await p.locator(sel(id, part)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2, b.width]; };
  const touch = (type, x, y, timestamp) => s.send("Input.dispatchTouchEvent", { type, timestamp, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  return { p, ctx, at, touch, tap: (id, part) => p.click(sel(id, part)), key: (id, k, part = "weight") => p.press(sel(id, part), k),
    says: (id) => p.$$eval(`#${id}-dial [aria-valuetext]`, (l) => l.map((n) => n.getAttribute("aria-valuetext")).join(" | ")),
    boxes: () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll("#form .dial ~ [hidden] input, #form .dial ~ [hidden] .seg")].map((e) => [e.id, e.value ?? e.dataset.value ?? ""]).filter((x) => x[1] !== ""))),
    go: async () => { await p.click('#form button[type="submit"]'); await p.waitForTimeout(80); await shut(p); return ((await p.locator("#form > .calc-sec:last-of-type .form-error:visible, #form > .form-error:visible, #form .form-error:visible").first().textContent({ timeout: 300 }).catch(() => "")) || "").replace(/\u00a0/g, " ").replace(/\s*Show me$/, "").trim(); },
    swipe: async (id, by, n, gap = 16) => { const [x, y] = await at(id), t = Date.now() / 1000; await touch("touchStart", x, y, t); for (let i = 1; i <= n; i++) await touch("touchMove", x + by * i / n, y, t + i * gap / 1000); await touch("touchEnd", 0, 0, t + (n * gap + (gap > 10 ? 110 : 4)) / 1000); await p.waitForTimeout(60); } };      // slow: a pause before letting go, so it doesn't coast
}
const CASES = {
  async "nothing is answered until the visitor does"() {
    for (const dir of [MAX, MUSCLE]) { const t = await open(dir); eq(await t.boxes(), dir === MUSCLE ? { tbf: "10" } : {}, dir + ": the dim numbers don't count"); await t.ctx.close(); }
    const t = await open(MUSCLE); eq(await t.go(), "Please set your height. If 5'9\" is right, tap it.", "height is asked for"); ok(await t.p.evaluate(() => { const f = document.querySelector("#height-dial").closest(".field"); return f.classList.contains("field-invalid"); }), "and marked");
    await t.p.locator(".form-error:visible button, .form-error:visible a").first().click(); await t.p.waitForTimeout(700); eq(await t.p.evaluate(() => document.activeElement.closest(".dial")?.id + " " + document.activeElement.dataset.part), "height-dial weight", "Show me goes to its ruler");
    await t.tap("height", "number"); ok(!await t.p.evaluate(() => document.querySelector("#height-dial").closest(".field").classList.contains("field-invalid")), "setting it clears the mark"); eq((await t.boxes())["height-in"], "9", "a tap takes the dim number");
    await t.p.fill("#weight", "180"); eq(await t.go(), "Please measure and set your wrist. If 7.0 in is right, tap it.", "then the wrist"); await t.tap("wrist", "number"); eq(await t.go(), "Please measure and set your ankle. If 8.8 in is right, tap it.", "then the ankle"); await t.tap("ankle", "number");
    await t.p.evaluate(() => { const b = document.getElementById("bf"); b.dispatchEvent(new Event("input", { bubbles: true })); }); eq(await t.go(), "Please set how long you've been training. If 1–2 years is right, tap it.", "then the years"); await t.tap("years", "number"); eq(await t.go(), "", "and then it answers"); ok(await t.p.locator("#results").isVisible(), "with a result");
    await t.key("tbf", "ArrowRight"); ok(!await t.p.locator("#results").isVisible(), "a moved ruler clears the old result"); await t.ctx.close();
  },
  async "a weight and its reps"() {
    const t = await open(MAX); await t.p.click("[data-value=bench]"); eq(await t.go(), "Please enter the weight and reps. If 225 lb for 5 reps is right, tap the weight.", "both are asked for at once");
    await t.swipe("set", -39, 12); eq([await t.says("set"), await t.boxes()], ["240 lb | 5 reps", { weight: "240", reps: "5" }], "three marks along, and the reps come with it"); ok(await t.p.evaluate(() => buzz) >= 3, "with a tick for each");
    await t.tap("set", "r+"); await t.tap("set", "w-"); eq(await t.boxes(), { weight: "235", reps: "6" }, "+ and -"); for (let i = 0; i < 6; i++) await t.key("set", "ArrowRight", "reps"); eq((await t.boxes()).reps, "10", "ten reps at the most"); await t.key("set", "Home", "reps"); eq(await t.says("set"), "235 lb | 1 rep", "one at the least");
    await t.tap("set", "number"); await t.p.fill("#set-dial .dial-exact", "227.5"); await t.p.keyboard.press("Enter"); await t.p.waitForTimeout(80); ok(!await t.p.locator("#results").isVisible(), "Enter takes the weight, and waits for Calculate"); eq((await t.boxes()).weight, "227.5", "an exact weight is kept");
    await t.p.click("[data-name=units] [data-value=metric]"); eq([await t.says("set"), (await t.boxes()).weight], ["103.2 kg | 1 rep", "103.2"], "in kg"); await t.p.click("[data-name=units] [data-value=imperial]"); eq((await t.boxes()).weight, "227.5", "and back, as typed");
    eq(await t.go(), "", "it answers"); ok(await t.p.locator("#results").isVisible(), "with a result"); await t.ctx.close();
  },
  async "each measurement: drag, keys, typing, units, limits"() {
    const t = await open(MUSCLE); await t.swipe("height", -39, 12); eq([await t.says("height"), (await t.boxes())["height-ft"], (await t.boxes())["height-in"]], ["6'0\"", "6", "0"], "5'9\" and three inches is 6'0\""); await t.key("height", "ArrowLeft"); eq(await t.says("height"), "5'11\"", "and one back");
    await t.swipe("wrist", 26, 12); eq((await t.boxes()).wrist, "6.8", "the wrist, in tenths"); await t.tap("ankle", "number"); await t.tap("ankle", "number"); await t.p.fill("#ankle-dial .dial-exact", "9.25"); await t.p.keyboard.press("Enter"); await t.p.waitForTimeout(80); eq((await t.boxes()).ankle, "9.25", "the ankle, typed");
    await t.p.click("[data-name=units] [data-value=metric]"); eq([await t.says("height"), await t.says("wrist"), await t.says("ankle"), await t.says("tbf")], ["180.3 cm", "17.27 cm", "23.5 cm", "10%"], "in cm"); await t.p.click("[data-name=units] [data-value=imperial]"); eq([await t.says("height"), await t.says("wrist"), await t.says("ankle")], ["5'11\"", "6.8 in", "9.25 in"], "and back");
    await t.key("height", "Home"); eq(await t.says("height"), "4'0\"", "the shortest"); await t.key("height", "End"); eq(await t.says("height"), "7'6\"", "the tallest"); ok(await t.p.locator('#height-dial [data-part="number"]').isHidden(), "feet and inches aren't typed"); 
    await t.key("tbf", "Home"); eq((await t.boxes()).tbf, "5", "a man's lowest target");
    await t.key("years", "Home"); eq([await t.says("years"), (await t.boxes()).years], ["Under 1 year", "0"], "the years, from"); await t.swipe("years", -73, 12); eq((await t.boxes()).years, "1", "one stop along"); await t.key("years", "End"); eq([await t.says("years"), (await t.boxes()).years], ["3+ years", "3"], "to"); await t.ctx.close();
    const u = await open(MUSCLE); await u.p.evaluate(() => document.querySelector("[data-name=sex] [data-value=f]").click()); eq(await u.says("tbf"), "20%", "an untouched target follows the sex");
    eq([await u.says("height"), await u.says("wrist"), await u.says("ankle"), await u.boxes()], ["5'4\", not set yet", "6 in, not set yet", "8.3 in, not set yet", { tbf: "20" }], "and so do the suggestions, still only suggestions"); eq(await u.go(), "Please set your height. If 5'4\" is right, tap it.", "in the error too");
    await u.tap("height", "number"); await u.p.evaluate(() => document.querySelector("[data-name=sex] [data-value=m]").click()); eq([await u.says("height"), await u.says("wrist")], ["5'4\"", "7 in, not set yet"], "one that is set stays, whatever the sex"); await u.p.evaluate(() => document.querySelector("[data-name=sex] [data-value=f]").click()); await u.key("tbf", "Home"); eq(await u.says("tbf"), "8%", "a woman's lowest is 8"); await u.ctx.close();
  },
  async "a thumb that scrolls over a ruler changes nothing"() {
    for (const iphone of [false, true]) { const t = await open(MUSCLE, { iphone }); for (const id of IDS[MUSCLE]) { const was = [await t.says(id), await t.boxes()], [x, y] = await t.at(id), top = await t.p.evaluate(() => scrollY); const way = top > 200 ? 1 : -1;
      await t.touch("touchStart", x, y); for (let i = 1; i <= 12; i++) { await t.touch("touchMove", x + (i % 3), y + way * i * 11); await t.p.waitForTimeout(16); } await t.touch("touchEnd"); await t.p.waitForTimeout(250);
      ok(Math.abs(await t.p.evaluate(() => scrollY) - top) > 60, `${id}${iphone ? " (iPhone)" : ""}: the page scrolls`); eq([await t.says(id), await t.boxes()], was, `${id}${iphone ? " (iPhone)" : ""}: and the number stays`); } await t.ctx.close(); }
  },
  async "an iPhone that keeps the finger: the page follows it"() {      // a browser that never takes the scroll itself: touch-action none stands in for Safari's switch
    const t = await open(MUSCLE, { iphone: true }); eq(await t.p.evaluate(() => document.querySelectorAll(".dial .dial-feel").length), 5, "a switch over each ruler"); await t.p.addStyleTag({ content: ".dial [data-part=weight], .dial .dial-feel, .dial .dial-feel * { touch-action: none !important; }" });
    const [x, y] = await t.at("ankle"), was = await t.says("ankle"), top = await t.p.evaluate(() => scrollY); await t.touch("touchStart", x, y); await t.p.waitForTimeout(260); for (let i = 1; i <= 15; i++) { await t.touch("touchMove", x, y - i * 10); await t.p.waitForTimeout(16); } await t.p.waitForTimeout(120); await t.touch("touchEnd"); await t.p.waitForTimeout(250);
    const went = await t.p.evaluate(() => scrollY) - top; ok(went > 90 && went < 170, "150px of finger, about as much page: " + went); eq(await t.says("ankle"), was, "and the number stays"); await t.ctx.close();
  },
  async "a scroll that starts on a key, or on the ruler, keeps the result and the error"() {      // it wiped the result, and left reps nobody chose (Dec 2026)
    const t = await open(MAX), { p } = t, flick = async (part, side = 0) => { const [x, y] = await t.at("set", part), top = await p.evaluate(() => scrollY); await t.touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await t.touch("touchMove", x + side * i, y - i * 11); await p.waitForTimeout(16); } await t.touch("touchEnd"); await p.waitForTimeout(250); return Math.abs(await p.evaluate(() => scrollY) - top) > 40; };
    const buzzed = () => p.evaluate(() => { const n = buzz; buzz = 0; return n; });
    for (const part of ["r-", "r+", "w-", "w+", "weight"]) { ok(await flick(part), part + ": the page scrolls"); eq([await t.boxes(), await t.says("set")], [{}, "225 lb, not set yet | 5 reps, not set yet"], part + ": nothing is set by it"); } eq(await buzzed(), 0, "and nothing is felt");
    await p.click("[data-value=bench]"); await t.go(); ok(await flick("r+") && await p.locator(".form-error:visible").count() === 1, "the error stays");
    await t.tap("set", "number"); await t.go(); for (const part of ["r-", "w+", "weight"]) { await flick(part, part === "weight" ? 0.6 : 0); ok(await p.locator("#results").isVisible(), part + ": the result stays"); } eq(await t.boxes(), { weight: "225", reps: "5" }, "and what it was for");
    await buzzed(); for (const [part, want] of [["w+", "230 lb | 5 reps"], ["r+", "230 lb | 6 reps"]]) { const [x, y] = await t.at("set", part); await t.touch("touchStart", x, y); await p.waitForTimeout(60); await t.touch("touchEnd"); await p.waitForTimeout(120); eq([await t.says("set"), await buzzed()], [want, 1], part + ": a tap is one step and one tick"); } ok(!await p.locator("#results").isVisible(), "a real change clears the result");
    const [x, y] = await t.at("set", "w-"); await t.touch("touchStart", x, y); await p.waitForTimeout(900); await t.touch("touchEnd"); await p.waitForTimeout(150); const held = +(await t.boxes()).weight; ok(held <= 220 && held >= 180, "a hold keeps going, and is kept: " + held); await t.ctx.close();
  },
  async "an error offers the number that is on the screen"() {
    const t = await open(MAX), { p } = t, err = async () => (await p.locator(".form-error:visible").textContent()).replace(/\u00a0/g, " "); await p.click("[data-value=bench]"); await t.go(); await p.click("[data-name=units] [data-value=metric]"); eq((await err()).trim(), "Please enter the weight and reps. If 100.0 kg for 5 reps is right, tap the weight.", "in kg after the switch"); eq(await p.evaluate(() => { const c = (s) => getComputedStyle(document.querySelector(s)).color; return c(".dial-mid .label") === c(".form-error"); }), true, "and its name is red"); 
    await t.tap("set", "number"); await t.tap("set", "number"); for (const v of ["227.", "102.25", "1000."]) { await p.fill("#set-dial .dial-exact", v); ok(await p.evaluate(() => { const e = document.querySelector("#set-dial .dial-exact"); return e.scrollWidth <= e.clientWidth + 1; }), "typed, it fits its box: " + v); } await t.ctx.close();
    const u = await open(MUSCLE); await u.go(); await u.p.evaluate(() => document.querySelector("[data-name=sex] [data-value=f]").click()); ok(/If 5'4" is right/.test((await u.p.locator("#form .form-error:visible").textContent()).replace(/\u00a0/g, " ")), "and a woman's after Female"); await u.ctx.close();
  },
  async "answers written in by the page: Back, a saved result, another tool"() {
    const t = await open(MUSCLE); await t.key("height", "ArrowRight"); await t.key("wrist", "ArrowRight"); await t.key("years", "End"); const was = await t.boxes(); await t.p.goto(BASE + "/protein-calculator-1/"); await t.p.goBack(); await t.p.waitForTimeout(900);
    const now = await t.boxes(), said = [await t.says("height"), await t.says("wrist")]; ok(now["height-in"] ? said.join() === "5'10\",7.1 in" : said.join() === "5'9\",7 in", "after Back the ruler says what its box holds: " + JSON.stringify([now, said])); ok(was["height-in"] === "10", "(it was set)");
    await t.p.evaluate(() => { const w = document.getElementById("wrist"); w.value = "6.4"; w.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector('#years [data-value="0"]').click(); }); eq([await t.says("wrist"), await t.says("years")], ["6.4 in", "Under 1 year"], "a box or button set by script moves its ruler"); await t.ctx.close();
  },
  async "drawn before the scripts, and the same after"() {
    for (const dir of [MAX, MUSCLE]) for (const width of [320, 390, 1280]) { const t = await open(dir, { width, wide: width > 1000 }), look = () => t.p.evaluate(() => [...document.querySelectorAll(".dial")].map((d) => { const b = d.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), Math.round(b.top + scrollY)].join(); }));
      const after = await look(); ok(await t.p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${dir} ${width}: nothing sticks out`); await t.ctx.route(/dial.*\.js/, (r) => r.abort()); t.p.removeAllListeners("pageerror"); await t.p.reload(); await t.p.waitForTimeout(700); eq(await look(), after, `${dir} ${width}: same size and place`); ok(await t.p.evaluate(() => [...document.querySelectorAll(".dial")].every((d) => d.querySelectorAll("text").length > 4)), "with its marks and number"); await t.ctx.close(); }
  },
  async "the number rolls, keeps its place, and stays in its window"() {
    const t = await open(MUSCLE, { motion: true }), { p } = t; await t.at("height"); await p.click('#height-dial [data-part="w+"]'); await p.waitForTimeout(400);
    // a foot mark stands above the digits: its window has to be taller than they are
    ok(await p.evaluate(() => [...document.querySelectorAll("#height-dial > svg g:last-child svg")].every((w) => { const t = w.querySelector("text"), size = +w.getAttribute("font-size"); return +t.getAttribute("y") >= 0.6 * size; })), "room for the foot and inch marks");
    const x = () => p.evaluate(() => +document.querySelector("#height-dial > svg g:last-child svg").getAttribute("x")), five10 = await x(); await p.click('#height-dial [data-part="w-"]'); await p.waitForTimeout(400); eq(await x(), five10, "the feet don't move from 5'10\" to 5'9\"");
    // the ankle over 10, and off an exact number: the point and the digits beside it stay where they are (it jumped 14px, Dec 2026)
    const point = () => p.evaluate(() => { const w = [...document.querySelectorAll("#ankle-dial > svg g:last-child svg")].find((e) => e.firstChild.textContent === "."); return [w.getAttribute("x"), w.getAttribute("font-size")].map((n) => (+n).toFixed(2)).join(); }), say = async (v) => { await p.evaluate((v) => { const a = document.getElementById("ankle"); a.value = v; a.dispatchEvent(new Event("input", { bubbles: true })); }, v); await p.waitForTimeout(250); return point(); };
    const home = await say("9.9"); for (const v of ["10", "9.25", "10.25", "13"]) eq(await say(v), home, "the ankle's point stays put at " + v); await t.ctx.close();
  },
};
(async () => {
  browser = await chromium.launch(); const names = Object.keys(CASES).filter((n) => n.includes(process.argv[2] || "")), next = async () => { const n = names.shift(); if (!n) return; try { await CASES[n](); } catch (e) { ok(false, n + ": " + e.message.split("\n")[0]); } return next(); };
  await Promise.all([next(), next(), next()]); await browser.close(); console.log(`dial: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
