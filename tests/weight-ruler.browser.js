// Browser test: the weight ruler a weigh-in is logged with (members.js weightRuler, drawn and moved by weigh-ruler.js) and
// the site's touch rules: a double tap never zooms, a pinch does, and no field is small enough for an iPhone to zoom in on.
//   Drags are real touches with the finger's own clock (CDP), as in where-do-you-rank.browser.js. A stand-in
//   navigator.vibrate collects the ticks. Chromium only: how an iPhone ticks and zooms can't be tried here.
// Run: python3 -m http.server 8765 (in the repo), then BASE=http://localhost:8765 node tests/weight-ruler.browser.js [name]
"use strict";
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const { member, BASE, day } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : ": " + JSON.stringify(a) + ", not " + JSON.stringify(b)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SH = "dialog.mb-sheet[open] ", F = SH + ".mb-ruler input", R = SH + ".mb-ruler [role=slider]";
const ago = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

async function open(b, o = {}, where = "/trending-weight-tracker/") {
  const m = await member(b, Object.assign({ seed: "notToday", reduced: true }, o)), p = m.page, cdp = await p.context().newCDPSession(p);
  await p.addInitScript(() => { window.buzz = []; Object.defineProperty(navigator, "vibrate", { configurable: true, value: (n) => { window.buzz.push([performance.now(), n]); return true; } }); });
  await p.goto(m.BASE + where); await p.waitForSelector("[data-act=sheet], [data-act=log]"); await sleep(o.reduced === false ? 1800 : 500);
  await p.tap(where === "/profile/" ? "[data-act=log]" : ".mb-logfirst, .mb-loggedtop [data-act=sheet], [data-act=sheet]"); await p.waitForSelector(SH + "form"); await sleep(o.reduced === false ? 800 : 200);
  const touch = (type, x, y, timestamp) => cdp.send("Input.dispatchTouchEvent", { type, timestamp, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const mid = async () => { const r = await p.locator(R).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  return { m, p, touch, mid, val: () => p.inputValue(F), say: () => p.getAttribute(R, "aria-valuetext"),
    unit: await p.locator(SH + ".mb-ruler").evaluate((e) => e.clientWidth / 400),
    tap: async (dx) => { const [x, y] = await mid(); await touch("touchStart", x + dx, y); await touch("touchEnd"); },
    // by: px. slow: it rests before letting go, so it doesn't coast. fast: let go on the move
    swipe: async (by, n = 20, gap = 16, slow = true, from = 0) => { const [x, y] = await mid(), t0 = Date.now() / 1000; await touch("touchStart", x + from, y, t0); for (let i = 1; i <= n; i++) await touch("touchMove", x + from + by * i / n, y, t0 + i * gap / 1000); await touch("touchEnd", 0, 0, t0 + (n * gap + (slow ? 110 : 4)) / 1000); },
    done: async (what) => { eq(m.errors, [], what + ": no page errors"); await m.ctx.close(); } };
}

const CASES = {
  async "a drag moves it with the finger, a tenth a mark"(b) {
    const t = await open(b), { p, unit } = t, was = +(await t.val());
    eq(await t.say(), was.toFixed(1) + " pounds", "it opens on the last weigh-in"); eq(await p.locator(SH + "button[data-step]").count(), 0, "no minus or plus keys");
    eq(await p.evaluate(() => document.activeElement.getAttribute("role")), "slider", "focus is on the ruler, so no keyboard comes up");
    await t.swipe(-20 * unit); eq(await t.val(), (was + 0.2).toFixed(1), "two marks left: 0.2 more"); await t.swipe(50 * unit); eq(await t.val(), (was - 0.3).toFixed(1), "five marks right: 0.5 less");
    await t.swipe(-3); eq(await t.val(), (was - 0.3).toFixed(1), "a finger that barely moves changes nothing");
    // under the finger the whole way: the marks have moved exactly as far as it has
    const [x, y] = await t.mid(), at = () => p.evaluate(() => { const l = [...document.querySelectorAll(".mb-ruler svg text")].filter((n) => n.getAttribute("font-size") === "20" && +n.getAttribute("opacity") > 0)[0]; return +l.textContent * 100 - (+l.getAttribute("x") - 200); });
    const a0 = await at(); await t.touch("touchStart", x, y); let off = 0, far = 0;
    // (a busy browser can hand the page a move a frame late: the marks are compared with where the page has last been told the finger is, read in the same instant)
    await p.evaluate((x) => { window.__fingerX = x; addEventListener("pointermove", (e) => { window.__fingerX = e.clientX; }, true); }, x);
    const both = () => p.evaluate(() => { const l = [...document.querySelectorAll(".mb-ruler svg text")].filter((n) => n.getAttribute("font-size") === "20" && +n.getAttribute("opacity") > 0)[0]; return [+l.textContent * 100 - (+l.getAttribute("x") - 200), window.__fingerX]; });
    for (let i = 1; i <= 12; i++) { await t.touch("touchMove", x - i * 4.3, y); await sleep(16); const [ruler, finger] = await both(); far = x - finger; off = Math.max(off, Math.abs(ruler - a0 - far / unit)); }
    for (let i = 0; i < 40 && Math.abs(far - 12 * 4.3) > 0.05; i++) { await sleep(25); far = x - (await both())[1]; }
    const end = (await both())[0] - a0; await t.touch("touchEnd"); ok(off < 0.05, "1:1 with the finger (" + off.toFixed(3) + " units off at most)"); ok(Math.abs(end - 12 * 4.3 / unit) < 0.05, "and the whole way with it (" + end.toFixed(2) + " units)");
    await t.done("drag");
  },
  async "a flick coasts, lands on a mark, and Save takes the number it is heading for"(b) {
    const t = await open(b, { reduced: false }), { p } = t, was = +(await t.val());
    await t.swipe(-150, 8, 8, false); const to = +(await t.val()); ok(to - was > 4 && to - was < 25, "a hard flick: " + was + " to " + to);
    const film = await p.evaluate(() => new Promise((done) => { const out = [], t0 = performance.now(); (function look(n) { const l = [...document.querySelectorAll(".mb-ruler svg text")].filter((x) => x.getAttribute("font-size") === "20" && +x.getAttribute("opacity") > 0)[0]; out.push(+l.textContent - (+l.getAttribute("x") - 200) / 100); if (n - t0 < 1700) requestAnimationFrame(look); else done(out); })(t0); }));
    ok(film[0] < to - 0.5, "still gliding after the finger has left (" + film[0].toFixed(2) + ")"); eq(film.filter((v, i) => i && v < film[i - 1] - 1e-6).length, 0, "never back"); ok(Math.max(...film) <= to + 0.001 && Math.abs(film[film.length - 1] - to) < 0.001, "and stops square on its mark, never past it");
    await t.swipe(-2 * 40, 6, 8, false); await sleep(60); await t.tap(60); await sleep(300); const caught = +(await t.val()); ok(caught > to && Math.abs(caught * 10 - Math.round(caught * 10)) < 1e-6, "a finger on a gliding ruler stops it there: " + caught);
    await t.swipe(100, 6, 8, false); const last = await t.val(); await p.fill("#mb-note", "x"); await p.click(SH + "button[type=submit]"); await sleep(300); if (await p.locator(SH + "form").count()) await p.click(SH + "button[type=submit]"); await sleep(1300);
    eq(t.m.db.weight_log.filter((r) => r.logged_on === ago(0)).map((r) => (+r.weight).toFixed(1)), [last], "saved: what it said"); await t.done("flick");
  },
  async "a tap at a side is one step, every tap"(b) {
    for (const reduced of [true, false]) {
      const t = await open(b, { reduced }), was = +(await t.val()); await t.tap(90); eq(await t.val(), (was + 0.1).toFixed(1), "right: 0.1 more"); await t.tap(-90); await t.tap(-90); eq(await t.val(), (was - 0.1).toFixed(1), "left, twice: 0.1 less each");
      for (let i = 0; i < 6; i++) await t.tap(40); eq(await t.val(), (was + 0.5).toFixed(1), "six quick taps, six steps" + (reduced ? "" : ", while it moves")); await t.tap(2); eq(await t.val(), (was + 0.5).toFixed(1), "on the marker: nothing"); await t.done("taps");
    }
  },
  async "ticks: one a mark when slow, thinned when fast, none without a finger"(b) {
    const t = await open(b, { reduced: false }), { p, unit } = t, clear = () => p.evaluate(() => { const b = window.buzz; window.buzz = []; return b; });
    await p.press(R, "ArrowRight"); await p.fill(F, "205.0"); await p.click(SH + "[data-u=kg]"); await p.click(SH + "[data-u=lb]"); await p.press(R, "End"); await p.press(R, "Home"); await p.fill(F, "205.0"); await p.focus("#mb-note"); await sleep(300); eq((await clear()).length, 0, "keys, typing and the unit: silent");
    const [x, y] = await t.mid(); await t.touch("touchStart", x, y); for (let i = 1; i <= 40; i++) { await t.touch("touchMove", x - i * 3 * unit, y); await sleep(28); } await sleep(140); await t.touch("touchEnd"); await sleep(300);
    const slow = await clear(); eq(await t.val(), "206.2", "twelve marks"); ok(slow.length >= 9 && slow.length <= 12, "a slow drag: a tick a mark (" + slow.length + " of 12)"); eq([slow.filter((q) => q[1] === 16).length, slow.every((q) => q[1] <= 16)], [1, true], "the whole number a little stronger, and all of them short");
    await t.swipe(-150, 8, 8, false); await sleep(1700); const fast = await clear(), marks = Math.round((+(await t.val()) - 206.2) * 10); let near = 1e9; fast.forEach((q, i) => { if (i) near = Math.min(near, q[0] - fast[i - 1][0]); });
    ok(fast.length > 0 && fast.length < marks / 2 && near >= 39, "a flick: " + fast.length + " ticks for " + marks + " marks, never closer than 40ms (" + Math.round(near) + ")"); await t.tap(90); eq((await clear()).length, 1, "a tapped step is one tick"); await t.done("ticks");
    const n = await member(b, { seed: "notToday", reduced: true }), q = n.page; await q.addInitScript(() => { delete Navigator.prototype.vibrate; }); await q.goto(n.BASE + "/trending-weight-tracker/"); await sleep(1500); await q.click(".mb-logfirst"); await sleep(300); await q.press(R, "ArrowRight"); const c = await q.locator(R).boundingBox(); await q.mouse.move(c.x + 200, c.y + 20); await q.mouse.down(); await q.mouse.move(c.x + 120, c.y + 20, { steps: 8 }); await q.mouse.up(); eq(n.errors, [], "a phone that can't: nothing happens, and nothing breaks"); await n.ctx.close();
  },
  async "a scroll that starts on the ruler scrolls the sheet and changes nothing; a drag never moves the sheet"(b) {
    const t = await open(b, { width: 390, height: 430 }), { p } = t, was = await t.val(), top = () => p.evaluate(() => { const d = document.querySelector("dialog[open]"); return [Math.round(d.scrollTop), Math.round(d.getBoundingClientRect().top)]; });
    const [x, y] = await t.mid(), Y = Math.min(y, 380), t0 = Date.now() / 1000; await t.touch("touchStart", x, Y, t0); for (let i = 1; i <= 12; i++) await t.touch("touchMove", x + i / 3, Y - i * 8, t0 + i * 0.016); await t.touch("touchEnd", 0, 0, t0 + 0.2); await sleep(250); ok((await top())[0] > 20, "the sheet scrolled: " + (await top())[0]); eq(await t.val(), was, "and the weight is what it was");
    const a = await top(); await t.swipe(-60, 12); eq(await top(), a, "dragged sideways: the sheet stays put"); ok(+(await t.val()) > +was, "and the weight moved"); ok(await p.locator(SH + "form").count() === 1, "still open");
    // a drag that wanders up and out of the panel is still that drag, and never a tap outside the sheet
    const v = +(await t.val()), [x2, y2] = await t.mid(); await t.touch("touchStart", x2, y2); for (let i = 1; i <= 10; i++) await t.touch("touchMove", x2 - i * 8, y2); for (let i = 1; i <= 8; i++) await t.touch("touchMove", x2 - 80, y2 - i * 40); await sleep(120); await t.touch("touchEnd"); await sleep(200); ok(+(await t.val()) > v && await p.locator(SH + "form").count() === 1, "ends far above it: kept, and the sheet is open"); await t.done("scroll");
  },
  async "a first weigh-in: a dim suggestion that doesn't count until it is chosen"(b) {
    const t = await open(b, { seed: "empty" }), { p, m } = t, dim = () => p.evaluate(() => document.querySelector(".mb-ruler > svg").lastChild.getAttribute("fill"));
    eq([await t.val(), await t.say(), await dim()], ["", "180.0 pounds, not set yet", "#77779c"], "180, dim, and nothing in the form"); ok(/Slide, or tap the number to type/.test(await p.textContent(SH + "form")), "it says how");
    await p.click(SH + "button[type=submit]"); await sleep(300); eq([(await p.textContent(SH + ".mb-err")).trim(), m.db.weight_log.length, await p.evaluate(() => document.activeElement.getAttribute("role"))], ["Set your weight first.", 0, "slider"], "Save saves nothing, says why, and brings up no keyboard"); eq(await p.getAttribute(R, "aria-describedby"), "mb-logerr", "the ruler is described by it");
    await p.click(SH + "[data-u=kg]"); eq(await t.say(), "80.0 kilograms, not set yet", "in kg, a round 80, still not theirs"); await p.click(SH + "[data-u=lb]");
    await p.tap(F); await sleep(100); eq([await t.val(), await p.getAttribute(F, "placeholder")], ["", "180.0"], "tapping the number opens an empty field over it"); await p.focus("#mb-note"); eq(await t.say(), "180.0 pounds, not set yet", "left empty: still not set");
    await t.tap(1); eq([await t.val(), await t.say(), await dim()], ["180.0", "180.0 pounds", "#fcfbff"], "a tap on the marker says yes, that one"); eq(await p.locator(SH + ".mb-err:visible").count(), 0, "the message is gone");
    await p.click(SH + "button[type=submit]"); await sleep(900); eq(m.db.weight_log.map((r) => +r.weight), [180], "and it is saved"); await t.done("first");
  },
  async "typing: exact, in place, and never lost"(b) {
    const t = await open(b), { p } = t, was = await t.val(), box = () => p.evaluate(() => { const u = document.querySelector(".mb-ruler .mb-u").getBoundingClientRect(); return [u.left, u.top].map((v) => +v.toFixed(1)); });
    const u0 = await box(); await p.tap(F); await sleep(150); eq(await p.evaluate(() => { const e = document.activeElement; return [e.name, e.selectionStart, e.selectionEnd]; }), ["w", 0, was.length], "a tap on the number selects it"); eq(await box(), u0, "and the unit doesn't move"); const air = await p.evaluate(() => { const f = document.activeElement, c = getComputedStyle(f); return document.querySelector(".mb-ruler .mb-u").getBoundingClientRect().left - f.getBoundingClientRect().right - parseFloat(c.outlineWidth) - parseFloat(c.outlineOffset); }); ok(air > 1.8, "with air between it and the outline (" + air.toFixed(1) + "px)");
    ok(parseFloat(await p.$eval(F, (e) => getComputedStyle(e).fontSize)) >= 16, "big enough that an iPhone doesn't zoom in on it"); await p.keyboard.type("201,37"); eq(await t.val(), "201,37", "as typed, comma and all"); eq(await t.say(), "201.4 pounds", "said as it will be saved"); await p.focus("#mb-note"); eq(await t.val(), "201.4", "then as it will be saved");
    await p.fill(F, "2x"); await p.focus("#mb-note"); eq(await t.val(), "2x", "not a number: left there to be put right"); ok(await p.$eval(F, (e) => getComputedStyle(e).opacity === "1"), "and in sight"); await p.click(SH + "button[type=submit]"); await sleep(200); ok(/between 44 and 1,499/.test(await p.textContent(SH + ".mb-err")), "and refused");
    await t.swipe(-30 * t.unit); ok(/^201\.\d$/.test(await t.val()), "a drag takes over from it: " + await t.val()); await t.done("typing");
  },
  // It pointed at the old weight until the field was left (Dec 2026)
  async "the ruler glides to a weight as it is typed, and waits while it isn't one yet"(b) {
    const at = (p) => p.evaluate(() => { const l = [...document.querySelectorAll(".mb-ruler svg text")].filter((n) => n.getAttribute("font-size") === "20" && +n.getAttribute("opacity") > 0)[0]; return +(+l.textContent - (+l.getAttribute("x") - 200) / 100).toFixed(2); });
    for (const reduced of [false, true]) {
      const t = await open(b, { reduced }), { p } = t, was = +(await t.val()), who = reduced ? "reduced motion: " : ""; await p.tap(F); await sleep(300);
      await p.keyboard.type("21"); await sleep(320); eq(await at(p), was, who + "\"21\" isn't a weight yet: it stays at " + was);
      await p.evaluate(() => { window.film = []; const look = () => { const l = [...document.querySelectorAll(".mb-ruler svg text")].filter((n) => n.getAttribute("font-size") === "20" && +n.getAttribute("opacity") > 0)[0]; film.push(+l.textContent - (+l.getAttribute("x") - 200) / 100); }; document.querySelector("dialog[open] .mb-ruler input").addEventListener("input", () => { film = []; look(); (function on() { look(); window.on = requestAnimationFrame(on); })(); }, { once: true }); });
      await p.keyboard.type("3"); await sleep(420); eq(await at(p), 213, who + "\"213\": it is there, and the field still open"); const film = await p.evaluate(() => { cancelAnimationFrame(window.on); return film; });
      if (reduced) eq(film.filter((v) => Math.abs(v - 213) > 0.01).length, 0, "in one go"); else ok(film.some((v) => v > was + 0.2 && v < 212.8) && !film.some((v, i) => i && v < film[i - 1] - 1e-6), "it slides there, never back (" + film.length + " frames)");
      await p.keyboard.type(".4"); await sleep(320); eq([await at(p), await t.val(), await p.evaluate(() => { const e = document.activeElement; return [e.name, e.selectionStart, e.selectionEnd]; })], [213.4, "213.4", ["w", 5, 5]], who + "the tenths too, and the caret is where they are typing");
      await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft"); await p.keyboard.press("Backspace"); await p.keyboard.type("5"); await sleep(320); eq([await at(p), await t.val(), await p.evaluate(() => document.activeElement.selectionStart)], [215.4, "215.4", 3], who + "a digit changed in the middle: so does the caret");
      for (let i = 0; i < 2; i++) await p.keyboard.press("Backspace"); await p.keyboard.type("x"); await sleep(320); eq(await t.val(), "2x.4", "not a number"); ok(Math.abs((await at(p)) - 215.4) < 0.01, who + "and it stays where it was"); eq(await p.evaluate(() => buzz.length), 0, who + "nothing is felt"); await t.done("typed");
    }
  },
  // Every turn of the phone drew another ruler under the first (Dec 2026)
  async "a phone turned on its side and back: one ruler, and the weight being set is still there"(b) {
    const local = []; for (let k = 40; k > 0; k--) local.push({ date: ago(k), weight: +(184 + Math.sin(k)).toFixed(1), unit: "lb", note: "", tags: [] });
    const m = await member(b, { signedIn: false, local, reduced: true, width: 390, height: 844 }), p = m.page, L = ".wt-log .mb-ruler [role=slider]", W = "#wt-weight";
    const turn = async () => { for (const [width, height] of [[844, 390], [390, 844], [844, 390], [390, 844]]) { await p.setViewportSize({ width, height }); await sleep(250); } };
    const parts = (q) => p.evaluate((x) => { const r = document.querySelector(x); return [r.querySelectorAll("[role=slider]").length, r.querySelectorAll(":scope > svg").length, r.querySelectorAll("input").length]; }, q), under = (q) => p.evaluate((x) => { const f = document.querySelector(x), u = f.parentNode.querySelector(".mb-u"), a = f.getBoundingClientRect(), c = u.getBoundingClientRect(); return c.left > a.right && c.left - a.right < 9; }, q);
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(1800); if (!(await p.locator(W).count())) await p.click("[data-act=log-open]"); await sleep(300);
    const lines = () => p.evaluate(() => document.querySelectorAll("#wt-chart > *").length), n0 = await lines(); await p.press(L, "ArrowRight"); const set = await p.inputValue(W); await turn();
    eq([await parts(".wt-log .mb-ruler"), await p.inputValue(W), await p.getAttribute(L, "aria-valuetext")], [[1, 1, 1], set, set + " pounds"], "turned four times: one ruler, still on " + set); eq(await lines(), n0, "and one chart");
    await p.focus(W); await p.keyboard.type("186.2"); await turn(); eq([await p.inputValue(W), await p.evaluate(() => document.activeElement.id), await parts(".wt-log .mb-ruler"), await under(W)], ["186.2", "wt-weight", [1, 1, 1], true], "turned while typing: the field is still open, over its number"); await p.press(L, "ArrowRight"); eq(await p.inputValue(W), "186.3", "and the ruler works"); eq(m.errors, [], "local: no page errors"); await m.ctx.close();
    const i = await member(b, { signedIn: false, local, reduced: true, width: 390, height: 844, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F79 Instagram 334.0.4.32.98" }); await i.page.goto(i.BASE + "/trending-weight-tracker/"); await i.page.waitForSelector(".wt-inapp .bm-si-body"); for (const [width, height] of [[844, 390], [390, 844]]) { await i.page.setViewportSize({ width, height }); await sleep(300); } eq(await i.page.locator(".wt-inapp .bm-signin").count(), 1, "in Instagram's browser: one sign-in box, too"); await i.ctx.close();
    const t = await open(b); { const q = t.p, sizes = [[844, 390], [390, 844], [844, 390], [390, 844]]; await t.swipe(-20 * t.unit); const v = await t.val(); for (const [width, height] of sizes) { await q.setViewportSize({ width, height }); await sleep(200); } eq([await q.locator(R).count(), await t.val()], [1, v], "the weigh-in sheet: one, and its weight"); await q.focus(F); await q.keyboard.type("201.3"); for (const [width, height] of sizes) { await q.setViewportSize({ width, height }); await sleep(200); } eq([await q.locator(R).count(), await t.val(), await q.evaluate(() => document.activeElement.name)], [1, "201.3", "w"], "and while typing"); }
    await t.done("turned");
  },
  async "keys and what a screen reader hears"(b) {
    const t = await open(b), { p } = t; await p.fill(F, "205.6"); await p.focus(R); const at = async (k) => { await p.keyboard.press(k); return t.val(); };
    eq([await at("ArrowRight"), await at("ArrowUp"), await at("ArrowLeft"), await at("ArrowDown"), await at("PageUp"), await at("PageDown")], ["205.7", "205.8", "205.7", "205.6", "206.6", "205.6"], "arrows a tenth, Page keys a whole one"); eq([await at("End"), await at("ArrowRight"), await at("Home"), await at("ArrowLeft")], ["1499.9", "1499.9", "44.0", "44.0"], "and it stops at what can be saved");
    await p.click(SH + "[data-u=kg]"); await p.focus(R); eq([await at("End"), await at("Home"), await p.getAttribute(R, "aria-valuemin"), await p.getAttribute(R, "aria-valuemax"), await t.say()], ["700.0", "20.0", "20", "700", "20.0 kilograms"], "in kg too"); eq(await p.getAttribute(R, "aria-label"), "Weight", "named"); await p.keyboard.press("Enter"); eq(await p.evaluate(() => document.activeElement.name), "w", "Enter opens the field"); await t.done("keys");
  },
  async "units and dates keep each weigh-in's own number"(b) {
    const t = await open(b, { seed: () => ({ profiles: [{ user_id: "U", display_name: "Alex", character: { id: "tiny", options: {} }, preferred_unit: "lb", seen_stats: [], notes_notice_seen: true }], saved_results: [], weight_log: [[3, 93.1, "kg"], [2, 205.3, "lb"]].map(([k, w, u], i) => ({ id: "w" + i, user_id: "U", logged_on: ago(k), weight: w, unit: u, note: null, tags: [], updated_at: new Date().toISOString() })) }) }), { p } = t;
    eq(await t.val(), "205.3", "the last one"); for (let i = 0; i < 4; i++) { await p.click(SH + "[data-u=kg]"); eq(await t.val(), "93.1", "in kg"); await p.click(SH + "[data-u=lb]"); } eq(await t.val(), "205.3", "there and back four times: the same weight");
    await p.fill(SH + "input[name=date]", ago(3)); await sleep(200); eq([await t.val(), await p.textContent(SH + ".mb-ruler .mb-u"), await p.getAttribute(SH + "[data-u=kg]", "aria-pressed")], ["93.1", "kg", "true"], "a day logged in kg opens with its own number (it was converted twice before: 42.2)"); await t.done("units");
  },
  async "the prompt goes when the weight changes, and nothing jumps under the finger"(b) {
    const t = await open(b, { reduced: false }), { p } = t; await p.fill(F, "240"); await p.click(SH + "button[type=submit]"); await sleep(400); ok(/Save anyway\?/.test(await p.textContent(SH + ".mb-err")), "far from the trend: asked");
    const [x, y] = await t.mid(); await p.evaluate(() => { window.tops = []; (function look() { tops.push(document.querySelector(".mb-ruler").getBoundingClientRect().top); requestAnimationFrame(look); })(); }); await t.touch("touchStart", x, y); for (let i = 1; i <= 25; i++) { await t.touch("touchMove", x - i * 3, y); await sleep(16); } await sleep(120); await t.touch("touchEnd"); await sleep(400);
    const tops = await p.evaluate(() => tops), hop = Math.max(...tops.map((v, i) => (i ? Math.abs(v - tops[i - 1]) : 0))), all = tops[tops.length - 1] - tops[0]; ok(await p.isHidden(SH + ".mb-err") && !/anyway/i.test(await p.textContent(SH + "button[type=submit]")), "moved: it is gone"); ok(all > 40 && hop < all * 0.62, "the sheet eases down (" + Math.round(all) + "px, " + Math.round(hop) + " in its biggest frame)"); eq(+(await t.val()) > 240, true, "and the drag went on: " + await t.val()); await t.done("prompt");
  },
  async "it fits, and every part of it can be hit"(b) {
    for (const [width, height, seed] of [[390, 844, "notToday"], [360, 640, "notToday"], [360, 640, "established"], [360, 640, "empty"], [320, 640, "notToday"]]) {
      const t = await open(b, { width, height, seed }), { p } = t, g = await p.evaluate(() => { const r = (s) => document.querySelector("dialog[open] " + s).getBoundingClientRect(), i = r(".mb-ruler input"), s = r(".mb-ruler [role=slider]"), b = r("button[type=submit]"); return { field: [i.width, i.height], bar: [s.width, s.height], gap: s.top - i.bottom, save: b.bottom, side: document.documentElement.scrollWidth - innerWidth, h: innerHeight }; }), who = width + "x" + height + " " + seed;
      ok(g.field[1] >= 48 && g.bar[1] >= 48 && g.gap > -1, who + ": number " + g.field.map(Math.round) + ", ruler " + g.bar.map(Math.round)); ok(g.save + 4 <= g.h && g.side <= 0, who + ": Save is on the screen (" + Math.round(g.save) + " of " + g.h + ")"); await t.done(who);
    }
  },
  async "the same ruler from Profile, and in the log form of someone without an account"(b) {
    const t = await open(b, {}, "/profile/"), was = +(await t.val()); await t.swipe(-20 * t.unit); eq(await t.val(), (was + 0.2).toFixed(1), "from Profile"); await t.done("Profile");
    const m = await member(b, { signedIn: false, local: [{ date: ago(3), weight: 184.2, unit: "lb", note: "", tags: [] }], reduced: true }), p = m.page, L = ".wt-log .mb-ruler [role=slider]", W = "#wt-weight";
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(1800); if (!(await p.locator(W).count())) await p.click("[data-act=log-open]"); await sleep(300);
    eq([await p.inputValue(W), await p.getAttribute(L, "aria-valuetext"), await p.evaluate(() => document.activeElement.getAttribute("role"))], ["", "184.2 pounds, not set yet", "slider"], "it stands on the last weigh-in, dim, and doesn't count"); await p.click("form[data-form=log] button[type=submit]"); await sleep(200); eq((await p.textContent("form[data-form=log] .pf-err")).trim(), "Set your weight first.", "nothing to save yet");
    await p.press(L, "ArrowLeft"); eq([await p.inputValue(W), await p.isHidden("form[data-form=log] .pf-err")], ["184.1", true], "a step sets it"); await p.click("[data-unit=kg]"); await sleep(200); eq([await p.inputValue(W), await p.getAttribute(L, "aria-valuetext")], ["83.5", "83.5 kilograms"], "the other unit: the same weight"); await p.click("form[data-form=log] button[type=submit]"); await sleep(600);
    ok(await p.evaluate(() => Object.keys(localStorage).some((k) => /83\.5/.test(localStorage.getItem(k)))), "saved"); eq(m.errors, [], "local: no page errors"); await m.ctx.close();
  },
  async "touch: a double tap never zooms, a pinch always can, and no field makes an iPhone zoom in"(b) {
    const ROOT = path.join(__dirname, ".."), skip = /^(archive|node_modules|tools|supabase|lab|docs|coming-soon|test-output|api|assets|tests)\//;
    const pages = []; (function walk(d) { fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => { const r = d + e.name; if (e.name[0] === "." || skip.test(r + "/")) return; if (e.isDirectory()) walk(r + "/"); else if (/\.html$/.test(e.name)) pages.push(r); }); })("");
    ok(pages.length > 15, pages.length + " pages"); const metas = pages.filter((f) => /user-scalable|maximum-scale|minimum-scale/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))); eq(metas, [], "no page stops anyone zooming");
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" }); await c.route((u) => u.origin !== new URL(BASE).origin, (r) => r.abort());
    // allowed by an element and everything it is in: what the browser does with a finger there
    const look = (p) => p.evaluate(() => { const zoom = [], pinch = [], small = [];
      document.querySelectorAll("body *").forEach((e) => { const r = e.getBoundingClientRect(), own = getComputedStyle(e), n = e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + "." + String(e.className.baseVal === undefined ? e.className : e.className.baseVal).trim().replace(/\s+/g, ".");
        if (own.touchAction === "auto") zoom.push(n);
        if (r.width && r.height && own.touchAction !== "manipulation" && !/pinch-zoom/.test(own.touchAction)) pinch.push(n + " " + own.touchAction);
        if (e.matches("input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden], [type=button], [type=submit], [hidden], [aria-hidden=true] *), textarea, select") && parseFloat(own.fontSize) < 16) small.push(n + " " + own.fontSize); });
      return { zoom: [...new Set(zoom)].slice(0, 5), pinch: [...new Set(pinch)], small: [...new Set(small)], root: getComputedStyle(document.documentElement).touchAction }; });
    const all = { zoom: [], small: [], pinch: [] }; for (const f of pages) { const p = await c.newPage(); await p.goto(BASE + "/" + f.replace(/index\.html$/, "")).catch(() => {}); await sleep(150); const s = await look(p).catch(() => null); if (s) { s.zoom.forEach((z) => all.zoom.push(f + " " + z)); s.small.forEach((z) => all.small.push(f + " " + z)); s.pinch.forEach((z) => all.pinch.push(z)); if (s.root !== "manipulation") all.zoom.push(f + " html"); } await p.close(); }
    eq(all.zoom, [], "every element on every page leaves double tap out"); eq(all.small, [], "every field is 16px or more"); console.log("       narrower on purpose: " + [...new Set(all.pinch)].join(" | "));
    ok(all.pinch.every((z) => /rk-range|rk-bottom-top|bm-world|pp-wipe/.test(z)), "and a pinch works on everything but the few things that are dragged"); await c.close();
    const t = await open(b), { p } = t, s = await look(p); eq([s.zoom, s.small], [[], []], "the open weigh-in sheet too"); eq(await p.$eval(R, (e) => getComputedStyle(e).touchAction), "pan-y pinch-zoom", "the ruler keeps its own: up and down scrolls, two fingers zoom");
    // a real pinch, on the sheet
    const cdp = await p.context().newCDPSession(p), [x, y] = await t.mid(); const two = (type, d) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x - d, y, id: 0 }, { x: x + d, y, id: 1 }] }); const was = await t.val(); await two("touchStart", 20); for (let i = 1; i <= 12; i++) { await two("touchMove", 20 + i * 8); await sleep(16); } await two("touchEnd"); await sleep(200); ok(await p.evaluate(() => visualViewport.scale) > 1.2, "two fingers on the ruler zoom the page (" + (await p.evaluate(() => visualViewport.scale)).toFixed(2) + "x)"); eq(await t.val(), was, "and leave the weight alone"); await t.done("touch");
  }
};

(async () => {
  const b = await chromium.launch(), only = process.argv[2];
  for (const name of Object.keys(CASES)) { if (only && !name.includes(only)) continue; console.log(name); try { await CASES[name](b); } catch (e) { fail++; console.log("  FAIL", name + ": " + e.message.split("\n").slice(0, 4).join(" ")); } }
  await b.close(); console.log(`\nweight-ruler: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
