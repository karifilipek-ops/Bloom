// The home <-> tool trips (Option A, assets/js/handoff.js) and the pieces of main that the members branch must keep:
// every calculator tile (all 8, Fiber included; Creatine retired in PR #9), the Supplement Research Index and the two Coming soon teasers start a
// trip in, with bm-a-in on <html> within 300 ms of the arriving page's start (handoff.js decides in the <head>, before
// the first frame), and come back with one (the index and the teasers with bm-a-sri); every trip ends with no bm-a*
// class left on <html>; reduced motion turns the trip off; Tiny V4 draws on the 7 calculators that have it (Fiber with
// the protein scene) and 1RM keeps its deadlift sprite; and the home page keeps its "choose a tool" heading and its
// stylesheets; and the pop-up footer Tiny's shadow sits under his feet, and holds still with reduced motion (peek).
// At phone and desktop widths: signed out at the live site's address (https://www.bodymath.io, answered from BASE: the
// public host, where accounts are off from the first frame and guests see the weight teaser), and, with the member
// harness (when this tree has it), signed in on its stand-in database, where home must really be signed in (html.mb-on,
// My tools) with the member tab bar on arrival and on every return.
// Run against a local server: BASE=http://localhost:8765 node tests/site-trips.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const BASE = process.env.BASE || "http://localhost:8765";
const LIVE = "https://www.bodymath.io";
const CALCS = ["/calorie-calculator-tdee/", "/protein-calculator-1/", "/1-rep-max-calculator/", "/vo2-max-calculator/",
  "/muscle-gain-potential-calculator/", "/how-long-should-i-diet-calculator/",
  "/fiber-calculator/", "/where-do-you-rank/"];
// Tiny V4's scene on each calculator footer (layout.js, BodymathTiny routes). Fiber has no scene of its own and reuses the
// protein one; 1RM keeps its deadlift sprite instead, and Where Do You Rank? has no footer scene. (The Strength Standards
// calculator, with its strength scene, joined 1-Rep Max on main, 2026-12-23.)
const SCENE = { "/calorie-calculator-tdee/": "calorie", "/protein-calculator-1/": "protein", "/vo2-max-calculator/": "vo2",
  "/muscle-gain-potential-calculator/": "muscle",
  "/how-long-should-i-diet-calculator/": "diet", "/fiber-calculator/": "protein" };
const V4 = CALCS.filter((p) => p !== "/1-rep-max-calculator/" && p !== "/where-do-you-rank/");
// The index-style pages (main[data-sri-page]): the Supplement Research Index and the Coming soon teasers. Each comes back
// with bm-a-sri. The weight teaser is for guests only (data-guests): signed in, the real tracker replaces it.
const SOON = [
  { p: "/supplement-research-index/", name: "the Supplement Research Index" },
  { p: "/coming-soon/habit-tracker/", name: "the Habit Tracker teaser" },
  { p: "/coming-soon/trending-weight-tracker/", name: "the Trending Weight Tracker teaser", guests: true },
];
// bm-a-in must be on <html> this soon after the arriving page's document begins (before any of its own scripts run).
// The time between the click or tap and that moment belongs to the page being left (its snapshot for the page
// transition) and the request, not to the arriving page; it is printed but not counted, because on a busy machine it
// alone can pass 300 ms while the arriving page sets the class 40 ms in.
const IN_MS = 300;
// The member harness signs in a member without Habits: the tab bar reads Profile, Weight, Calculators.
const TABS = [["Profile", "/profile/", null], ["Weight", "/trending-weight-tracker/", null], ["Calculators", "/", "page"]];
const POSTHOG = "window.posthog={init(){},register(){},capture(){},identify(){},reset(){}};";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

// Every class the <html> element carries from its first script on, and when each first came (performance.now(): ms
// since this page started loading), so a trip class that is gone a second later still counts, and so does its timing.
// __t0 is when this document itself began: the watcher is the first script to run in it.
// Init scripts run before <html> exists, so the observer watches the document itself (the <html> element arriving
// and every class change on it) rather than an element that is not there yet.
const WATCH = () => {
  if (window !== window.top) return;   // only the page itself, not frames
  window.__cls = []; window.__at = []; window.__t0 = performance.now();
  const rec = () => {
    const el = document.documentElement, c = el && el.className;
    if (c && window.__cls[window.__cls.length - 1] !== c) { window.__cls.push(c); window.__at.push(performance.now()); }
  };
  new MutationObserver(rec).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  document.addEventListener("DOMContentLoaded", rec);
};
// A self-check that the watcher really runs (it once silently did not): the home page's first class is recorded.
const watching = (page) => page.evaluate(() => Array.isArray(window.__cls) && window.__cls.length > 0);
const seen = (page, cls) => page.evaluate((c) => (window.__cls || []).concat(document.documentElement.className).some((s) => s.split(/\s+/).includes(c)), cls);
// When a class first appeared on <html>: ms since the page started loading (at), and since its document began (doc);
// null if it never did.
const firstAt = (page, cls) => page.evaluate((c) => { const i = (window.__cls || []).findIndex((s) => s.split(/\s+/).includes(c));
  return i < 0 ? null : { at: Math.round(window.__at[i]), doc: Math.round(window.__at[i] - window.__t0) }; }, cls);

// Arriving at the far end of a trip: the trip class, set in time.
async function tripIn(page, label, what) {
  const r = await firstAt(page, "bm-a-in");
  ok(r !== null && r.doc <= IN_MS, `${label}: ${what} arrives with the trip in (bm-a-in ${r === null ? "never set" : `${r.doc} ms after the page began, ${r.at} ms after the navigation did`}; within ${IN_MS} ms)`);
}
// The trip is over when handoff.js takes bm-a off <html> (endTrip, as the page transition finishes, or at once when the
// trip can't run). It must end, and take every trip class with it.
async function settled(page, label, where) {
  const ended = await page.waitForFunction(() => !document.documentElement.classList.contains("bm-a"), null, { timeout: 8000 }).then(() => true, () => false);
  const left = await page.evaluate(() => document.documentElement.className.split(/\s+/).filter((c) => /^bm-a(-|$)/.test(c)));
  ok(ended && !left.length, `${label}: ${where}, the trip ends with no bm-a* class left on <html>` + (left.length ? ` (${left.join(" ")} still on${ended ? "" : " after 8 s"})` : ""));
}
// Signed in, home is the member's Calculators tab. Once sign-in is known (My tools drawn, and members.js has confirmed
// the first-frame mb-pre away), <html> has mb-on and there is exactly one tab bar, with Calculators the current page.
async function memberHome(page, label, where) {
  const known = await page.waitForFunction(() => !!document.querySelector(".mb-mytools") && !document.documentElement.classList.contains("mb-pre"), null, { timeout: 8000 }).then(() => true, () => false);
  const s = await page.evaluate(() => ({ on: document.documentElement.classList.contains("mb-on"), bars: document.querySelectorAll(".mb-tabs").length,
    tabs: [...document.querySelectorAll(".mb-tabs .mb-tab")].map((a) => [a.textContent.trim(), a.getAttribute("href"), a.getAttribute("aria-current")]) }));
  ok(known && s.on, `${label}: ${where}, home is signed in (html.mb-on, My tools)`);
  const right = s.bars === 1 && JSON.stringify(s.tabs) === JSON.stringify(TABS);
  ok(right, `${label}: ${where}, the member tab bar reads Profile, Weight, Calculators, with Calculators current` + (right ? "" : ` (${s.bars} bar(s): ${JSON.stringify(s.tabs)})`));
}
// Signed in on a calculator: still signed in (auth.js knows the member), and no member chrome there (the tab bar is for
// home and the member screens; a calculator keeps its own header).
async function memberCalc(page, label, p) {
  const known = await page.waitForFunction(() => !!(window.BMAuth && window.BMAuth.enabled && window.BMAuth.known && window.BMAuth.known()), null, { timeout: 8000 }).then(() => true, () => false);
  const s = await page.evaluate(() => ({ user: !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()), bars: document.querySelectorAll(".mb-tabs").length,
    chrome: document.documentElement.className.split(/\s+/).filter((c) => c === "mb-on" || c === "mb-pre") }));
  ok(known && s.user && !s.bars && !s.chrome.length, `${label}: on ${p}, still signed in, with no member tab bar` + (known && s.user ? "" : " (not signed in)") + (s.bars || s.chrome.length ? ` (${s.bars} bar(s), ${s.chrome.join(" ")})` : ""));
}

// Signed out: the live site's address, answered from BASE. At most 4 requests at a time: a burst of parallel requests
// from the test runner can overflow the static server's small listen queue and wait about a second for a retry, which
// is the test rig, not the page, and would skew the timing checks. Pages, scripts and stylesheets go to the front of
// the line, as a browser would put them, so the arriving page's <head> isn't kept waiting behind the page it left.
async function plainContext(browser, o) {
  const phone = o.width <= 500;
  const ctx = await browser.newContext(phone ? { viewport: { width: o.width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: o.reduced ? "reduce" : "no-preference" }
    : { viewport: { width: o.width, height: 900 }, deviceScaleFactor: 1, reducedMotion: o.reduced ? "reduce" : "no-preference" });
  let busy = 0; const queue = [];
  const take = (first) => new Promise((go) => { if (busy < 4) { busy++; go(); } else if (first) queue.unshift(go); else queue.push(go); });
  const give = () => { const next = queue.shift(); if (next) next(); else busy--; };
  await ctx.route(LIVE + "/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/ingest/")) return route.fulfill({ contentType: "application/javascript", body: POSTHOG });
    if (o.slowFonts && /\.woff2$/.test(u.pathname)) await new Promise((go) => setTimeout(go, o.slowFonts));   // a slow phone connection: the fonts arrive late
    await take(["document", "script", "stylesheet"].includes(route.request().resourceType()));
    try { await route.fulfill({ response: await route.fetch({ url: BASE + u.pathname + u.search }) }); }
    catch (e) { await route.abort().catch(() => {}); }
    finally { give(); }
  });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors, origin: LIVE };
}
async function memberContext(browser, o) {
  const file = path.join(__dirname, "members-harness.js");
  if (!fs.existsSync(file)) return null;
  // a member without Habits (the harness's Habits mode is testers, and this account isn't on its list): see TABS
  const m = await require(file).member(browser, { width: o.width, reduced: o.reduced, dpr: 1, seed: "established", mode: "testers", tester: false });
  return { ctx: m.ctx, page: m.page, errors: m.errors, origin: BASE };
}

async function round(browser, o) {
  const label = `${o.width}px${o.filter ? ", filtered" : ""}${o.signedIn ? ", signed in" : ""}`;
  const c = o.signedIn ? await memberContext(browser, o) : await plainContext(browser, o);
  if (!c) { console.log(`- ${label}: this tree has no member harness; skipped`); return; }
  const { ctx, page, errors, origin } = c;
  await ctx.addInitScript(WATCH);
  const home = async () => { await page.goto(origin + "/", { waitUntil: "load" }); await page.waitForTimeout(300); };
  console.log(`- ${label} (${origin})`);

  await home();
  ok(await watching(page), `${label}: the class watcher is running (trip classes are recorded, not just sampled)`);
  ok(await page.locator("#pick").textContent().then((t) => t.trim()) === "choose a tool", `${label}: home heading reads "choose a tool"`);
  const sheets = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => new URL(l.href).pathname));
  ok(sheets.includes("/supplement-research-index/tile.css"), `${label}: home loads the Supplement Research Index tile stylesheet`);
  if (o.signedIn) {
    ok(sheets.some((s) => /members\.css$/.test(s)), `${label}: home loads the members stylesheet`);
    await memberHome(page, label, "on arrival");
  } else {
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => !/(^|\s)mb-(on|pre)(\s|$)/.test(document.documentElement.className) && !document.querySelector(".mb-tabs")), `${label}: home is signed out (no member chrome)`);
  }

  // The flight needs the calculator's header icon already loaded (handoff.js: "its picture must be here to fly"); on a
  // cold cache the first visit simply arrives without it, by design. Load each page once so every trip below can fly.
  for (const p of CALCS.concat(SOON.map((t) => t.p))) await page.goto(origin + p, { waitUntil: "load" });

  for (const p of CALCS) {
    await home();
    const tile = page.locator(`main.home .tiles a.tile[href="${p}"]`);
    if (o.filter) { await page.click(`.tabs .tab[data-f="${o.filter(p)}"]`); await page.waitForTimeout(100); }
    const shown = await tile.isVisible();
    ok(shown, `${label}: home shows the ${p} tile${o.filter ? ` under "${o.filter(p)}"` : ""}`);
    if (!shown) continue;
    await tile.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
    await Promise.all([page.waitForURL(origin + p), tile.click()]);
    await page.waitForLoadState("load");
    const y = await page.evaluate(() => (JSON.parse(sessionStorage.getItem("bmHomeTrip") || "{}").y));   // where home was as it was left (Playwright's tap can scroll it)
    await tripIn(page, label, p);
    await settled(page, label, `on ${p}`);
    if (o.signedIn) await memberCalc(page, label, p);
    // back the way people come back: the header logo
    await Promise.all([page.waitForURL(origin + "/"), page.click(".site-header .brand-mark")]);
    await page.waitForLoadState("load");
    ok(await seen(page, "bm-a-back"), `${label}: back from ${p} with the trip back (bm-a-back)`);
    ok(!(await seen(page, "bm-a-sri")), `${label}: back from ${p} is not the index's trip`);
    await settled(page, label, `back from ${p}`);
    if (o.filter) {
      const f = await page.evaluate(() => (document.querySelector('.tabs .tab[aria-selected="true"]') || {}).getAttribute?.("data-f"));
      ok(f === o.filter(p), `${label}: back from ${p}, the "${o.filter(p)}" filter is still on`);
      const y2 = await page.evaluate(() => window.scrollY);
      ok(typeof y === "number" && Math.abs(y2 - y) <= 2, `${label}: back from ${p}, scrolled where it was (${y} -> ${y2})`);
    }
    if (o.signedIn) await memberHome(page, label, `back from ${p}`);
  }

  // The index and the teasers: in on the tile, back on the page's floating wordmark, with bm-a-back bm-a-sri.
  for (const t of SOON) {
    await home();
    const tile = page.locator(`main.home .tiles a.tile[href="${t.p}"]`);
    const there = (await tile.count()) === 1;
    if (t.guests && o.signedIn) {
      ok(!there || (await tile.evaluate((el) => el.hidden) && !(await tile.isVisible())), `${label}: ${t.name} is hidden (guests only: members have the real tracker)`);
      continue;
    }
    const group = there ? await tile.getAttribute("data-c") : null;
    if (o.filter && group) { await page.click(`.tabs .tab[data-f="${group}"]`); await page.waitForTimeout(100); }
    const shown = there && await tile.isVisible();
    ok(shown, `${label}: home shows the tile for ${t.name}${o.filter ? ` under "${group}"` : ""}`);
    if (!shown) continue;
    await tile.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
    await Promise.all([page.waitForURL(origin + t.p), tile.click()]);
    await page.waitForLoadState("load");
    const y = await page.evaluate(() => (JSON.parse(sessionStorage.getItem("bmHomeTrip") || "{}").y));
    await tripIn(page, label, t.name);
    await settled(page, label, `on ${t.name}`);
    await Promise.all([page.waitForURL(origin + "/"), page.click("main[data-sri-page] .wordmark", { force: true })]);   // it floats, so it is never "stable" for Playwright
    await page.waitForLoadState("load");
    ok(await seen(page, "bm-a-back") && await seen(page, "bm-a-sri"), `${label}: back from ${t.name} with bm-a-back bm-a-sri`);
    await settled(page, label, `back from ${t.name}`);
    if (o.filter) {
      const f = await page.evaluate(() => (document.querySelector('.tabs .tab[aria-selected="true"]') || {}).getAttribute?.("data-f"));
      ok(f === group, `${label}: back from ${t.name}, the "${group}" filter is still on`);
      const y2 = await page.evaluate(() => window.scrollY);
      ok(typeof y === "number" && Math.abs(y2 - y) <= 2, `${label}: back from ${t.name}, scrolled where it was (${y} -> ${y2})`);
    }
    if (o.signedIn) await memberHome(page, label, `back from ${t.name}`);
  }

  // Tiny V4 on the 7 calculators that have it (each with its own scene, Fiber with the protein one), the deadlift sprite on 1RM
  for (const p of V4) {
    await page.goto(origin + p, { waitUntil: "load" });
    const k = await page.evaluate(() => [...document.querySelectorAll("footer.site-footer canvas[data-tiny]")].map((cv) => cv.dataset.tiny));
    const right = k.length === 1 && k[0] === SCENE[p];
    ok(right, `${label}: ${p} footer draws Tiny V4 (the ${SCENE[p]} scene)` + (right ? "" : ` (found: ${k.join(", ") || "none"})`));
  }
  await page.goto(origin + "/1-rep-max-calculator/", { waitUntil: "load" });
  ok(await page.locator("footer.site-footer .dl").count() === 1 && await page.locator("footer.site-footer canvas[data-tiny]").count() === 0, `${label}: 1RM keeps its deadlift sprite`);

  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? " (" + errors.slice(0, 3).join(" | ") + ")" : ""));
  await ctx.close();
}

async function reduced(browser, width) {
  const { ctx, page, origin } = await plainContext(browser, { width, reduced: true });
  await ctx.addInitScript(WATCH);
  await page.goto(origin + "/", { waitUntil: "load" });
  const tile = page.locator(`main.home .tiles a.tile[href="${CALCS[1]}"]`);
  await tile.scrollIntoViewIfNeeded();
  await Promise.all([page.waitForURL(origin + CALCS[1]), tile.click()]);
  await page.waitForLoadState("load");
  ok(!(await seen(page, "bm-a")), `${width}px, reduced motion: no trip into a calculator`);
  await Promise.all([page.waitForURL(origin + "/"), page.click(".site-header .brand-mark")]);
  await page.waitForLoadState("load");
  ok(!(await seen(page, "bm-a")), `${width}px, reduced motion: no trip back`);
  await ctx.close();
}

// The pop-up footer Tiny on pages without a V4 scene (layout.js, the .peek; A17). Once he has landed, his shadow is centred
// under his feet (within 4 px), also when the fonts arrive late and reflow the text after he lands. With reduced motion he
// holds one still frame from the start: shown, no pop-up, breathing, blinking or sliding over 2 s.
async function peek(browser, width, o = {}) {
  const label = `${width}px${o.reduced ? ", reduced motion" : ""}${o.slowFonts ? ", fonts arrive late" : ""}`;
  const { ctx, page, errors, origin } = await plainContext(browser, { width, reduced: o.reduced, slowFonts: o.slowFonts });
  await page.goto(origin + "/privacy/", { waitUntil: o.slowFonts ? "domcontentloaded" : "load" });
  await page.locator("footer.site-footer").scrollIntoViewIfNeeded();
  await page.waitForTimeout(o.reduced && !o.slowFonts ? 500 : 6000);   // reduced motion: no pop-up to wait for
  const at = () => page.evaluate(() => {
    const g = document.querySelector("footer.site-footer .peek-guy"), s = document.querySelector("footer.site-footer .peek-shadow");
    const gr = g.getBoundingClientRect(), sr = s.getBoundingClientRect(), cs = getComputedStyle(g.parentNode);
    return { frame: getComputedStyle(g).backgroundPosition, flip: g.classList.contains("flip"), where: g.parentNode.style.transform,
      shown: +cs.opacity === 1 && cs.display !== "none" && cs.visibility !== "hidden" && gr.width > 0 && gr.height > 0,
      guy: (gr.left + gr.right) / 2, shadow: (sr.left + sr.right) / 2, shadowOn: s.classList.contains("on") };
  });
  if (o.reduced) {
    const seen = [await at()];
    for (let i = 0; i < 20; i++) { await page.waitForTimeout(100); seen.push(await at()); }
    const frames = [...new Set(seen.map((x) => x.frame + (x.flip ? " flip" : "")))], spots = [...new Set(seen.map((x) => x.where))];
    ok(seen.every((x) => x.shown), `${label}: the footer Tiny is shown`);
    ok(frames.length === 1 && spots.length === 1, `${label}: the footer Tiny holds one still frame for 2 s (frames: ${frames.join(" | ")}; spots: ${spots.join(" | ")})`);
  }
  const s = await at(), off = s.shadow - s.guy;
  ok(s.shadowOn && Math.abs(off) <= 4, `${label}: the footer Tiny's shadow is centred under his feet (${off.toFixed(1)} px off)`);
  ok(errors.length === 0, `${label}: no page errors on the footer Tiny's page` + (errors.length ? " (" + errors.slice(0, 3).join(" | ") + ")" : ""));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 360, 1280]) {
    await peek(browser, width);
    await peek(browser, width, { reduced: true });
  }
  await peek(browser, 390, { slowFonts: 3000 });
  await peek(browser, 390, { reduced: true, slowFonts: 3000 });
  const byGroup = (p) => (["/1-rep-max-calculator/", "/vo2-max-calculator/", "/muscle-gain-potential-calculator/", "/where-do-you-rank/"].includes(p) ? "training" : "nutrition");
  for (const width of [390, 1280]) {
    await round(browser, { width });
    await round(browser, { width, filter: byGroup });
    await reduced(browser, width);
    await round(browser, { width, signedIn: true });
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
