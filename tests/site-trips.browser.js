// The home <-> tool trips (Option A, assets/js/handoff.js) and the pieces of main that the members branch must keep:
// every calculator tile and the Supplement Research Index start a trip in and come back with one, reduced motion
// turns the trip off, Tiny V4 draws on the 7 calculators and 1RM keeps its deadlift sprite, and the home page keeps
// its "choose a tool" heading and both stylesheets. At phone and desktop widths; with the member harness (when this
// tree has it) also signed in. Run against a local server: BASE=http://localhost:8765 node tests/site-trips.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const BASE = process.env.BASE || "http://localhost:8765";
const CALCS = ["/calorie-calculator-tdee/", "/protein-calculator-1/", "/1-rep-max-calculator/", "/vo2-max-calculator/",
  "/strength-standards-calculator/", "/muscle-gain-potential-calculator/", "/creatine-calculator/", "/how-long-should-i-diet-calculator/"];
const V4 = CALCS.filter((p) => p !== "/1-rep-max-calculator/");
const SRI = "/supplement-research-index/";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

// Every class the <html> element carries from its first script on, so a trip class that is gone a second later still counts.
// Init scripts run before <html> exists, so the observer watches the document itself (the <html> element arriving
// and every class change on it) rather than an element that is not there yet.
const WATCH = () => {
  if (window !== window.top) return;   // only the page itself, not frames
  window.__cls = [];
  const rec = () => { const el = document.documentElement, c = el && el.className; if (c && window.__cls[window.__cls.length - 1] !== c) window.__cls.push(c); };
  new MutationObserver(rec).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  document.addEventListener("DOMContentLoaded", rec);
};
// A self-check that the watcher really runs (it once silently did not): the home page's first class is recorded.
const watching = (page) => page.evaluate(() => Array.isArray(window.__cls) && window.__cls.length > 0);
const seen = (page, cls) => page.evaluate((c) => (window.__cls || []).concat(document.documentElement.className).some((s) => s.split(/\s+/).includes(c)), cls);
const settle = (page) => page.waitForFunction(() => !document.documentElement.classList.contains("bm-a"), null, { timeout: 8000 }).catch(() => {});

async function plainContext(browser, o) {
  const phone = o.width <= 500;
  const ctx = await browser.newContext(phone ? { viewport: { width: o.width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: o.reduced ? "reduce" : "no-preference" }
    : { viewport: { width: o.width, height: 900 }, deviceScaleFactor: 1, reducedMotion: o.reduced ? "reduce" : "no-preference" });
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.posthog={init(){},register(){},capture(){},identify(){},reset(){}};" }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors };
}
async function memberContext(browser, o) {
  const file = path.join(__dirname, "members-harness.js");
  if (!fs.existsSync(file)) return null;
  const m = await require(file).member(browser, { width: o.width, reduced: o.reduced, dpr: 1, seed: "established" });
  return { ctx: m.ctx, page: m.page, errors: m.errors };
}

async function round(browser, o) {
  const label = `${o.width}px${o.filter ? ", filtered" : ""}${o.signedIn ? ", signed in" : ""}`;
  const c = o.signedIn ? await memberContext(browser, o) : await plainContext(browser, o);
  if (!c) { console.log(`- ${label}: this tree has no member harness; skipped`); return; }
  const { ctx, page, errors } = c;
  await ctx.addInitScript(WATCH);
  const home = async () => { await page.goto(BASE + "/", { waitUntil: "load" }); await page.waitForTimeout(300); };
  console.log(`- ${label}`);

  await home();
  ok(await watching(page), `${label}: the class watcher is running (trip classes are recorded, not just sampled)`);
  ok(await page.locator("#pick").textContent().then((t) => t.trim()) === "choose a tool", `${label}: home heading reads "choose a tool"`);
  const sheets = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => new URL(l.href).pathname));
  ok(sheets.includes("/supplement-research-index/tile.css"), `${label}: home loads the Supplement Research Index tile stylesheet`);
  if (o.signedIn) ok(sheets.some((s) => /members\.css$/.test(s)), `${label}: home loads the members stylesheet`);

  // The flight needs the calculator's header icon already loaded (handoff.js: "its picture must be here to fly"); on a
  // cold cache the first visit simply arrives without it, by design. Load each tool once so every trip below can fly.
  for (const p of CALCS.concat(SRI)) await page.goto(BASE + p, { waitUntil: "load" });

  for (const p of CALCS) {
    await home();
    const tile = page.locator(`main.home .tiles a.tile[href="${p}"]`);
    if (o.filter) { await page.click(`.tabs .tab[data-f="${o.filter(p)}"]`); await page.waitForTimeout(100); }
    await tile.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
    await Promise.all([page.waitForURL(BASE + p), tile.click()]);
    await page.waitForLoadState("load");
    const y = await page.evaluate(() => (JSON.parse(sessionStorage.getItem("bmHomeTrip") || "{}").y));   // where home was as it was left (Playwright's tap can scroll it)
    ok(await seen(page, "bm-a-in"), `${label}: ${p} arrives with the trip in (bm-a-in)`);
    await settle(page);
    // back the way people come back: the header logo
    await Promise.all([page.waitForURL(BASE + "/"), page.click(".site-header .brand-mark")]);
    await page.waitForLoadState("load");
    ok(await seen(page, "bm-a-back"), `${label}: back from ${p} with the trip back (bm-a-back)`);
    ok(!(await seen(page, "bm-a-sri")), `${label}: back from ${p} is not the index's trip`);
    await settle(page);
    if (o.filter) {
      const f = await page.evaluate(() => (document.querySelector('.tabs .tab[aria-selected="true"]') || {}).getAttribute?.("data-f"));
      ok(f === o.filter(p), `${label}: back from ${p}, the "${o.filter(p)}" filter is still on`);
      const y2 = await page.evaluate(() => window.scrollY);
      ok(typeof y === "number" && Math.abs(y2 - y) <= 2, `${label}: back from ${p}, scrolled where it was (${y} -> ${y2})`);
    }
  }

  await home();
  const sri = page.locator(`main.home .tiles a.tile[href="${SRI}"]`);
  await sri.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
  await Promise.all([page.waitForURL(BASE + SRI), sri.click()]);
  await page.waitForLoadState("load");
  ok(await seen(page, "bm-a-in"), `${label}: the Supplement Research Index arrives with the trip in`);
  await settle(page);
  await Promise.all([page.waitForURL(BASE + "/"), page.click("main[data-sri-page] .wordmark", { force: true })]);   // it floats, so it is never "stable" for Playwright;
  await page.waitForLoadState("load");
  ok(await seen(page, "bm-a-back") && await seen(page, "bm-a-sri"), `${label}: back from the index with bm-a-back bm-a-sri`);
  await settle(page);

  // Tiny V4 on the 7 calculators, the deadlift sprite on 1RM
  for (const p of V4) {
    await page.goto(BASE + p, { waitUntil: "load" });
    ok(await page.locator("footer.site-footer canvas[data-tiny]").count() === 1, `${label}: ${p} footer draws Tiny V4`);
  }
  await page.goto(BASE + "/1-rep-max-calculator/", { waitUntil: "load" });
  ok(await page.locator("footer.site-footer .dl").count() === 1 && await page.locator("footer.site-footer canvas[data-tiny]").count() === 0, `${label}: 1RM keeps its deadlift sprite`);

  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? " (" + errors.slice(0, 3).join(" | ") + ")" : ""));
  await ctx.close();
}

async function reduced(browser, width) {
  const { ctx, page } = await plainContext(browser, { width, reduced: true });
  await ctx.addInitScript(WATCH);
  await page.goto(BASE + "/", { waitUntil: "load" });
  const tile = page.locator(`main.home .tiles a.tile[href="${CALCS[1]}"]`);
  await tile.scrollIntoViewIfNeeded();
  await Promise.all([page.waitForURL(BASE + CALCS[1]), tile.click()]);
  await page.waitForLoadState("load");
  ok(!(await seen(page, "bm-a")), `${width}px, reduced motion: no trip into a calculator`);
  await Promise.all([page.waitForURL(BASE + "/"), page.click(".site-header .brand-mark")]);
  await page.waitForLoadState("load");
  ok(!(await seen(page, "bm-a")), `${width}px, reduced motion: no trip back`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const byGroup = (p) => (["/1-rep-max-calculator/", "/vo2-max-calculator/", "/strength-standards-calculator/", "/muscle-gain-potential-calculator/"].includes(p) ? "training" : "nutrition");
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
