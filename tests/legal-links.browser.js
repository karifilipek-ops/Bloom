// Legal links (X6; the one legal-links suite, C23). Signed out, at 390 and 1280, on home, the 8 calculators, the
// Supplement Research Index, the three legal pages, the Workout tracker and the coming-soon pages (whose shared footer
// is hidden or absent, so they carry their own nav.bm-legal): the page shows Privacy, Health data and Terms, linking to
// BMLegal.PRIVACY_URL, HEALTH_DATA_URL and TERMS_URL (read from assets/js/legal.js). Each link resolves 200, is at
// least 48px tall, is visible after the entrance animations settle (not covered, not transparent) and is reached
// with Tab. Both footer placements are checked: the one layout.js ships (its FOOTER_LEGAL constant) and the other one,
// by serving layout.js with that one line rewritten. The Tiny footer scenes are still there with the links.
// axe-core (root devDependency) on /terms/, /consumer-health-data/ and the privacy rewrite (docs/drafts/privacy.html,
// served at /privacy/ the way sign-off will publish it): 0 WCAG 2.2 AA violations in the main content.
// Member surfaces that already carry legal links (Privacy & support) are checked signed in through the members
// harness. No network. Needs the site served on BASE (default http://localhost:8765). Run: node tests/legal-links.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), vm = require("vm"), http = require("http");
const { member, BASE } = require("./members-harness");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let AXE;
try { AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"); }
catch (e) { console.log("FAIL axe-core is not installed (npm ci installs the pinned root devDependency)"); process.exit(1); }
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/js/legal.js"), "utf8"), sb);
const L = sb.window.BMLegal;
const WANT = [["Privacy", L.PRIVACY_URL], ["Health data", L.HEALTH_DATA_URL], ["Terms", L.TERMS_URL]];
const PRIVACY_DRAFT = "docs/drafts/privacy.html";   // published at /privacy/ at sign-off

const CALCS = ["/calorie-calculator-tdee/", "/protein-calculator-1/", "/vo2-max-calculator/", "/1-rep-max-calculator/",
  "/strength-standards-calculator/", "/muscle-gain-potential-calculator/", "/creatine-calculator/", "/how-long-should-i-diet-calculator/"];
// pages whose shared footer is hidden (lift.css) or absent: their own nav.bm-legal, no footer placement or scene
const OWN_NAV = ["/supplement-research-index/", "/workout-tracker/", "/coming-soon/habit-tracker/", "/coming-soon/trending-weight-tracker/"];
const PAGES = ["/"].concat(CALCS, ["/supplement-research-index/", "/privacy/", "/terms/", "/consumer-health-data/", "/workout-tracker/",
  "/coming-soon/habit-tracker/", "/coming-soon/trending-weight-tracker/"]);
const V4 = ["/calorie-calculator-tdee/", "/protein-calculator-1/", "/vo2-max-calculator/", "/strength-standards-calculator/",
  "/muscle-gain-potential-calculator/", "/creatine-calculator/", "/how-long-should-i-diet-calculator/"];

function status(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", () => resolve(0));
    req.setTimeout(5000, () => { req.destroy(); resolve(0); });
  });
}
function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.setEncoding("utf8"); res.on("data", (c) => (d += c)); res.on("end", () => resolve(d)); }).on("error", reject);
  });
}
// Entrance done: the page has dropped html.loading and no finite animation is still running.
async function settle(page) {
  const end = Date.now() + 9000;
  while (Date.now() < end) {
    const done = await page.evaluate(() => !document.documentElement.classList.contains("loading") &&
      document.getAnimations().every((a) => a.playState !== "running" || a.effect.getComputedTiming().endTime === Infinity)).catch(() => false);
    if (done) break;
    await sleep(150);
  }
  await sleep(300);
}
// The visible legal nav's links: [{text, href, h, visible, ...}] plus where the nav sits.
const footerLinks = (page) => page.evaluate(() => {
  const nav = [...document.querySelectorAll("nav.bm-legal")].find((n) => n.getClientRects().length && getComputedStyle(n).visibility !== "hidden");
  if (!nav) return null;
  nav.scrollIntoView({ block: "center" });
  const links = [...nav.querySelectorAll("a")].map((a) => {
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let op = 1, shown = true;
    for (let e = a; e; e = e.parentElement) { const s = getComputedStyle(e); op *= +s.opacity; if (s.visibility === "hidden" || s.display === "none") shown = false; }
    const hit = document.elementFromPoint(cx, cy);
    return { text: a.textContent.trim(), href: a.getAttribute("href"), h: r.height, w: r.width, op, shown, onTop: !!hit && (hit === a || a.contains(hit)) };
  });
  const f = nav.closest("footer.site-footer"), wrap = f && f.querySelector(".by-wrap");
  const wb = wrap ? wrap.getBoundingClientRect().bottom : null, nr = nav.getBoundingClientRect();
  return { cls: nav.className, inFooter: !!f, last: !!f && f.lastElementChild === nav, afterWrap: !!wrap && nav.previousElementSibling === wrap, gap: wb === null ? null : nr.top - wb,
    hairline: parseFloat(getComputedStyle(nav).borderTopWidth) > 0, links,
    tiny: !!f && !!f.querySelector("canvas[data-tiny]"), peek: !!f && !!f.querySelector(".peek"), deadlift: !!f && !!f.querySelector(".dl") };
});
// Tab from the top of the page until each legal link has had focus (at most 400 presses).
async function tabReaches(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); if (document.activeElement) document.activeElement.blur(); });
  await page.keyboard.press("Tab");   // the first press may only move focus into the page
  const seen = new Set();
  for (let i = 0; i < 400 && seen.size < 3; i++) {
    const h = await page.evaluate(() => { const a = document.activeElement; return a && a.closest && a.closest("nav.bm-legal") ? a.getAttribute("href") : null; });
    if (h) seen.add(h);
    await page.keyboard.press("Tab");
  }
  return seen;
}

(async () => {
  const b = await chromium.launch();
  const layoutSrc = await get(BASE + "/assets/js/layout.js");
  const m = layoutSrc.match(/var FOOTER_LEGAL = "([AB])";/g) || [];
  ok(m.length === 1, "layout.js has exactly one FOOTER_LEGAL constant (" + m.join(", ") + ")");
  const shipped = m.length ? m[0].slice(-3, -2) : "A";
  const other = shipped === "A" ? "B" : "A";
  ok(/<a href="\/privacy\/">Privacy<\/a>/.test(layoutSrc) && /<a href="\/consumer-health-data\/">Health data<\/a>/.test(layoutSrc) && /<a href="\/terms\/">Terms<\/a>/.test(layoutSrc) &&
    L.PRIVACY_URL === "/privacy/" && L.HEALTH_DATA_URL === "/consumer-health-data/" && L.TERMS_URL === "/terms/",
    "layout.js's link literals are BMLegal's URLs (" + WANT.map((w) => w[1]).join(", ") + ")");

  console.log("1. Each legal URL resolves");
  for (const [t, href] of WANT) ok((await status(BASE + href)) === 200, t + " " + href + " answers 200");

  const statuses = {};
  for (const variant of [shipped, other]) {
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      console.log(`2. Footer links, placement ${variant}${variant === shipped ? " (shipped)" : " (layout.js rewritten)"}, ${w}x${h}, signed out`);
      const ctx = await b.newContext(w < 500 ? { viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BM_HABITS_ENV=null;" }));
      if (variant !== shipped) await ctx.route("**/assets/js/layout.js*", async (route) => {
        const r = await route.fetch();
        route.fulfill({ response: r, body: (await r.text()).replace(`var FOOTER_LEGAL = "${shipped}";`, `var FOOTER_LEGAL = "${variant}";`) });
      });
      const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      for (const p of PAGES) {
        await page.goto(BASE + p, { waitUntil: "load" });
        await settle(page);
        const f = await footerLinks(page);
        const tag = `${variant} ${w} ${p}`;
        if (!f) { ok(false, tag + ": a footer legal nav exists"); continue; }
        ok(JSON.stringify(f.links.map((l) => [l.text, l.href])) === JSON.stringify(WANT), tag + ": Privacy, Health data, Terms link to BMLegal's URLs" +
          (JSON.stringify(f.links.map((l) => [l.text, l.href])) === JSON.stringify(WANT) ? "" : " (" + JSON.stringify(f.links.map((l) => [l.text, l.href])) + ")"));
        const small = f.links.filter((l) => l.h < 48).map((l) => l.text + " " + l.h.toFixed(1));
        ok(!small.length, tag + ": every link is at least 48px tall" + (small.length ? ": " + small.join(", ") : ""));
        const hidden = f.links.filter((l) => !l.shown || l.op < 0.99 || !l.onTop || l.w < 20).map((l) => l.text + JSON.stringify({ op: l.op, onTop: l.onTop, shown: l.shown }));
        ok(!hidden.length, tag + ": every link is visible after the entrance settles (opaque, on top)" + (hidden.length ? ": " + hidden.join(", ") : ""));
        if (OWN_NAV.includes(p)) ok(!f.inFooter, tag + ": the page's own legal nav is shown (its shared footer is hidden or absent)");
        else {
          ok(f.inFooter && f.last, tag + ": the legal nav is appended inside the shared footer");
          if (variant === "A") ok(!/\bbm-legal-b\b/.test(f.cls) && f.afterWrap && f.gap >= 0 && f.gap < 16 && !f.hairline, tag + ": placement A sits right under the credit (gap " + (f.gap === null ? "-" : f.gap.toFixed(1)) + "px)");
          else ok(/\bbm-legal-b\b/.test(f.cls) && f.gap >= 16 && f.hairline, tag + ": placement B is the strip with a hairline at the bottom of the footer (gap " + (f.gap === null ? "-" : f.gap.toFixed(1)) + "px)");
          const scene = V4.includes(p) ? f.tiny : p === "/1-rep-max-calculator/" ? f.deadlift : f.peek;
          ok(scene, tag + ": the footer scene is still there (" + (V4.includes(p) ? "Tiny V4 canvas" : p === "/1-rep-max-calculator/" ? "deadlift" : "pop-up") + ")");
        }
        const reached = await tabReaches(page);
        ok(WANT.every(([, href]) => reached.has(href)), tag + ": Tab reaches all three links (" + [...reached].join(", ") + ")");
        statuses[p] = statuses[p] || await status(BASE + p);
      }
      ok(!errors.length, `${variant} ${w}: no page errors` + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }
  }
  const notOk = Object.keys(statuses).filter((p) => statuses[p] !== 200);
  ok(!notOk.length, "every checked page answers 200" + (notOk.length ? ": " + notOk.join(", ") : ""));

  console.log("3. axe-core (WCAG 2.2 AA) on the legal pages, main content");
  for (const [label, p, draft] of [["/terms/", "/terms/"], ["/consumer-health-data/", "/consumer-health-data/"], ["privacy rewrite (" + PRIVACY_DRAFT + " at /privacy/)", "/privacy/", true]]) {
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: "reduce" });
      await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BM_HABITS_ENV=null;" }));
      if (draft) await ctx.route(BASE + "/privacy/", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: fs.readFileSync(path.join(ROOT, PRIVACY_DRAFT)) }));
      const page = await ctx.newPage();
      await page.goto(BASE + p, { waitUntil: "load" });
      await settle(page);
      if (draft) ok(await page.locator("p.draft-note").count() === 1 && /Version/.test(await page.locator("p.updated").innerText()), "the privacy route serves the rewrite");
      await page.addScriptTag({ content: AXE });
      const res = await page.evaluate(() => window.axe.run({ include: [["main"]] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } })
        .then((r) => ({ v: r.violations.map((v) => v.id + " (" + v.nodes.length + "): " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")), passes: r.passes.length })));
      ok(!res.v.length && res.passes > 5, `${label} at ${w}: 0 axe violations in main (${res.passes} rules pass)` + (res.v.length ? ": " + res.v.join("; ") : ""));
      await ctx.close();
    }
  }

  console.log("4. Member surfaces with legal links today (signed in, members harness)");
  {
    const mm = await member(b, { seed: "established", tester: true, reduced: true, width: 390 });
    await mm.page.goto(BASE + "/profile/?view=privacy"); await sleep(2200);
    const links = await mm.page.evaluate(() => [...document.querySelectorAll("main a[href]")].map((a) => a.getAttribute("href")));
    ok(links.includes(L.PRIVACY_URL), "Settings > Privacy & support links the privacy policy (" + L.PRIVACY_URL + ")");
    ok(!mm.errors.length, "no page errors on the member screen" + (mm.errors.length ? ": " + mm.errors.join("; ") : ""));
    await mm.ctx.close();
    // Pending for other tracks (C23 merges them here when they land); printed, not counted:
    const PENDING = [
      "P6: Settings > Privacy & support (/profile/?view=privacy) shows Privacy, Health data and Terms, each >= 48px",
      "P6: signed-in member pages (html.mb-on hides the footer: /profile/, /profile/character/, /trending-weight-tracker/, /progress-photos/, /body-measurements/) reach the three links through Settings > Privacy & support",
      "H (Habits session): /habits/ and /habits/demo/ (habits.css hides the footer) show the three links, and the Habits sign-in screen carries Terms and Privacy",
      "P1/X6: the save sheet (auth.js .bm-sheetfoot), the account menu and /profile/'s sign-in panel contain Terms and Privacy links",
    ];
    PENDING.forEach((x) => console.log("  pending", x));
  }

  await b.close();
  console.log(pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
