// Browser test: what the home page and the calculators cost on the public site, and the members beta code kept off it.
// assets/js/layout.js loads members.css and members.js only where accounts can be on (BM_ACCOUNTS_ON), and only on
// pages whose layout.js tag says data-members. Where accounts are off it loads the small assets/js/auth-off.js in place
// of auth.js (tests/accounts-switch.browser.js checks which file each host gets).
//   0. The public site as it ships, accounts on: a signed-out visitor pays for the sign-in and saving code, and no more than
//      the ACCOUNTS budget below on top of the accounts-off page; no part of it needs the database.
//   1. The public hosts (www.bodymath.io, bodymath.io, trainbloom-calculators.vercel.app), served from the local copy,
//      with the accounts switch off (the rollback): home and every calculator make no request for members.css or members.js, even in a browser
//      that holds a member's sign-in and member shell; and each page stays within its budget against main (below).
//   2. Where accounts can be on (localhost with a stand-in staging database): a member's first frame still has the
//      member code in and the member chrome drawn (no flash), and a signed-out visitor's first frame doesn't wait for it.
//      A returning member's home (opened again in the tab, or reloaded) shows at once, with no public fade-in; a
//      signed-out visitor keeps the fade-in.
// Run: python3 -m http.server 8765 (in the repo), then BASE=http://localhost:8765 node tests/page-weight.browser.js
// MEASURE=1 prints each page's first-party requests and bytes on www.bodymath.io instead of checking anything.
"use strict";
const { chromium } = require("playwright");
const { member, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = ["/", "/calorie-calculator-tdee/", "/protein-calculator-1/", "/fiber-calculator/", "/vo2-max-calculator/",
  "/1-rep-max-calculator/", "/muscle-gain-potential-calculator/",
  "/how-long-should-i-diet-calculator/", "/where-do-you-rank/", "/supplement-research-index/"];
const HOSTS = ["https://www.bodymath.io", "https://bodymath.io", "https://trainbloom-calculators.vercel.app"];
const MEMBERS = /^\/assets\/(css\/members\.css|js\/members\.js)$/;

// Main's first-party requests and bytes per page (origin/main 9ba0772a, 2026-12-29, re-measured after the home page sections and the rank tool changes; before that cd99ad60, 2026-12-23, after main's Where Do You Rank?, 1-Rep Max taking in Strength Standards, and the TDEE and calculator fixes; before that f8e8f523): measured with MEASURE=1 against
// `git archive origin/main` served by python3 -m http.server (the same page loads as this test makes: 390x844, reduced
// motion, www.bodymath.io, every request to the page's own host but /ingest/, uncompressed bytes as served).
// 2026-12-30, the rulers (dial.js): four more files on 1-Rep Max and Muscle Gain Potential (dial.css, haptics.js, dial.js, dial-fields.js, 51 KB,
// about 19 KB compressed) and the drawings in their HTML (+4.6 KB, +17.3 KB); the rank tool's ruler styles are their own file now (+1).
// Then 1-Rep Max's graph (orm-result.css, orm-result.mjs, rep-chart.mjs): three more files, and two more rulers in its HTML (bodyweight and age).
// 2026-12-30 (evening), all of it measured again on main as it is live (4f4f7078), after the rulers, 1-Rep Max's graph and the calculators' new
// motion: the error monitor is now in main's own numbers (one request), so the allowance below no longer holds it.
const MAIN = {
  "/": [28, 461130], "/calorie-calculator-tdee/": [24, 733204], "/protein-calculator-1/": [24, 714006],
  "/fiber-calculator/": [24, 512742], "/vo2-max-calculator/": [16, 459934], "/1-rep-max-calculator/": [24, 553708],
  "/muscle-gain-potential-calculator/": [20, 531248], "/how-long-should-i-diet-calculator/": [16, 452202],
  "/where-do-you-rank/": [39, 846000],            // one more: its own icon over its title, like every tool (Tony, 1 Jan 2027)
  "/supplement-research-index/": [28, 1295011],   // most of it is the first listed supplements' research files (ten then, seven since Protein Powder became three), fetched once the page is idle
};
// The budget: main plus what a branch adds on purpose. No new request on any of these pages, and 62 KB (it was one request and 56 KB while
// the monitor was new, then 48; the December 2026 design changes add 8.5 KB to day.css, about 2 KB compressed; Tony's nine Unslop changes of 31 December 4 KB more,
// and 6 KB on top of that on the Supplement Research Index, whose HTML lists a study count and a grade for all 62). These pages load auth-off.js (under 2 KB) while accounts are off: auth.js (over 90 KB), members.css (over 80 KB) or
// members.js (over 100 KB) coming back there breaks the byte limit.
const EXTRA_REQUESTS = 0, EXTRA_BYTES = (p) => (p === "/supplement-research-index/" ? 68 : 62) * 1024;

// One page load on a public host name, served from the local copy. Returns the first-party requests made by the time
// the page has loaded and the network has been quiet for a moment.
// What accounts add for a signed-out visitor (measured 2026-12-29: 7-8 more requests, 239-252 KB uncompressed, about 80 KB
// compressed: auth.js, signin.js, members.js and their styles). Room for small edits, not for another file of that size.
const ACCOUNTS = { requests: 9, bytes: 272 * 1024 };

async function weigh(b, host, p, seed, off) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const own = [], elsewhere = [], errors = [];
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== host) { elsewhere.push(u.href); return route.abort(); }
    if (u.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" });   // PostHog (proxied there)
    const res = await route.fetch({ url: BASE + u.pathname + u.search });
    let body = await res.body();
    if (off && u.pathname === "/assets/js/layout.js") body = Buffer.from(body.toString().replace(/var ACCOUNTS_LIVE = (true|false);/, "var ACCOUNTS_LIVE = false;"));
    own.push({ path: u.pathname, bytes: body.length });
    return route.fulfill({ response: res, body });
  });
  if (seed) await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(host + p, { waitUntil: "load" });
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(2000);
  const on = await page.evaluate(() => window.BM_ACCOUNTS_ON);
  await ctx.close();
  return { own, elsewhere, errors, on, requests: own.length, bytes: own.reduce((n, r) => n + r.bytes, 0) };
}

// A browser where a member has signed in before: a stored sign-in for production and for staging, and this tab's
// member shell (what makes the members branch draw the member chrome from the first frame).
function returningMember() {
  if (sessionStorage.getItem("__seeded")) return;
  const s = JSON.stringify({ access_token: "x.y.z", refresh_token: "r1", expires_at: 4102444800,
    user: { id: "11111111-2222-3333-4444-555555555555", aud: "authenticated", email: "member@example.com" } });
  localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", s);
  localStorage.setItem("sb-bmreview-auth-token", s);
  sessionStorage.setItem("bm.mbShell", JSON.stringify({ uid: "11111111-2222-3333-4444-555555555555", n: 4 }));
  sessionStorage.setItem("__seeded", "1");
}

// The state of the page's first frame (its first requestAnimationFrame comes with the first rendering opportunity).
// shown: main's children drawn above the fold, each with how visible it really is (its opacity times its ancestors':
// html.loading hides <main> itself while the public fade waits). reveal: how many of main's children layout.js's
// bloomShow animates in (counted at bloom:shown, which it fires once it has started them).
function firstFrame() {
  const seen = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= +getComputedStyle(e).opacity; return Math.round(o * 100) / 100; };
  requestAnimationFrame(() => {
    const css = document.querySelector('link[href="/assets/css/members.css"]'), tabs = document.querySelector("nav.mb-tabs"), foot = document.querySelector(".site-footer");
    const shown = Array.from(document.querySelectorAll("main > *")).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== "hidden"; })
      .map((el) => ({ el: (typeof el.className === "string" && el.className.split(" ")[0]) || el.tagName.toLowerCase(), o: seen(el) }));
    window.__firstFrame = { t: performance.now(), css: !!(css && css.sheet), html: document.documentElement.className,
      tabs: !!tabs && getComputedStyle(tabs).position === "fixed", footer: foot ? getComputedStyle(foot).display : null, footTop: foot ? Math.round(foot.getBoundingClientRect().top) : null, vh: innerHeight, shown,
      nav: (performance.getEntriesByType("navigation")[0] || {}).type };
  });
  document.addEventListener("bloom:shown", () => { window.__reveal = Array.from(document.querySelectorAll("main > *")).filter((el) => el.getAnimations().length > 0).length; }, { once: true });
}
const opacities = (ff) => JSON.stringify((ff.shown || []).map((x) => x.el + " " + x.o));
async function frameAndSheet(page) {
  await page.waitForFunction(() => window.__firstFrame, null, { timeout: 15000 }).catch(() => {});
  return page.evaluate(() => {
    const r = performance.getEntriesByType("resource").find((e) => /\/assets\/css\/members\.css$/.test(e.name));
    return { ff: window.__firstFrame || {}, cssEnd: r ? r.responseEnd : null, members: !!window.BMMembers };
  });
}

(async () => {
  const b = await chromium.launch();
  try {
    if (process.env.MEASURE) {
      for (const p of PAGES) { const w = await weigh(b, HOSTS[0], p, null, !process.env.ON); console.log(JSON.stringify(p) + ": [" + w.requests + ", " + w.bytes + "],"); }
      return;
    }

    console.log("0. The public site as it ships (accounts on), signed out");
    await Promise.all([0, 1, 2].map(async (k) => { for (const p of PAGES.filter((x, i) => i % 3 === k)) {
      const w = await weigh(b, HOSTS[0], p), [mr, mb] = MAIN[p], r = mr + EXTRA_REQUESTS + ACCOUNTS.requests, y = mb + EXTRA_BYTES(p) + ACCOUNTS.bytes;
      ok(w.on === true && !w.errors.length, `www.bodymath.io${p}: accounts on, no page errors` + (w.errors.length ? " (" + w.errors[0] + ")" : ""));
      ok(!w.elsewhere.some((x) => /supabase\.co/.test(x)), `www.bodymath.io${p}: signed out, nothing is asked of the database`);
      ok(w.requests <= r, `www.bodymath.io${p}: ${w.requests} first-party requests, budget ${r}`);
      ok(w.bytes <= y, `www.bodymath.io${p}: ${w.bytes} B, budget ${y}`);
    } }));

    console.log("1. The public hosts with accounts off: no members code, and within budget against main");
    for (const host of HOSTS) {
      const name = host.replace("https://", "");
      // www: a first visit (the budget); the other two: a browser holding a member's sign-in and this tab's member shell
      const seed = host === HOSTS[0] ? null : returningMember;
      for (const p of PAGES) {
        const w = await weigh(b, host, p, seed, true);
        const mem = w.own.filter((r) => MEMBERS.test(r.path)).map((r) => r.path);
        ok(w.on === false && mem.length === 0, `${name}${p}${seed ? " (a member's browser)" : ""}: accounts off and no request for members.css or members.js` + (mem.length ? " (" + mem.join(", ") + ")" : ""));
        ok(!w.errors.length, `${name}${p}: no page errors` + (w.errors.length ? " (" + w.errors[0] + ")" : ""));
        if (host !== HOSTS[0]) continue;
        const [mr, mb] = MAIN[p];
        ok(w.requests <= mr + EXTRA_REQUESTS, `${name}${p}: ${w.requests} first-party requests, budget ${mr + EXTRA_REQUESTS} (main ${mr})`);
        ok(w.bytes <= mb + EXTRA_BYTES(p), `${name}${p}: ${w.bytes} B, budget ${mb + EXTRA_BYTES(p)} (main ${mb} + ${EXTRA_BYTES(p)})`);
      }
    }

    console.log("2. Where accounts can be on (localhost, stand-in staging database), with members.css held back 1.2 s");
    const slowSheet = async (ctx) => ctx.route("**/assets/css/members.css", async (r) => { await sleep(1200); return r.fallback(); });
    { // a member who was just on a member screen in this tab
      const m = await member(b, { width: 390, height: 844, dpr: 1 });
      await m.ctx.addInitScript(firstFrame);
      await m.page.goto(BASE + "/profile/"); await sleep(2500);
      await slowSheet(m.ctx);
      await m.page.goto(BASE + "/", { waitUntil: "load" });
      let s = await frameAndSheet(m.page);
      ok(s.ff.css && s.cssEnd !== null && s.ff.t >= s.cssEnd, `member, home: the first frame comes after members.css arrived and has it (frame ${Math.round(s.ff.t)} ms, sheet ${Math.round(s.cssEnd)} ms)`);
      ok(/\bmb-on\b/.test(s.ff.html) && s.ff.tabs && s.ff.footer !== "none" && s.ff.footTop >= s.ff.vh - 90, `member, home: the first frame already shows the member chrome (mb-on, the tab bar, the footer below the first view: ${s.ff.html}, footer at ${s.ff.footTop} of ${s.ff.vh})`);
      // A returning member (this tab's member shell: mb-pre) gets no public fade-in: the brand, the hero and the tools are
      // all there in the first frame, as when the page linked members.js ahead of layout.js (members.js's early() shows
      // the page at once, and since layout.js loads it that call reaches layout.js's own bloomShow). Arriving from Profile
      // the weight card grows in (bm.grow) instead; a reload, Back, or home opened again from a calculator has no grow.
      const atOnce = (ff, nav) => /\bmb-pre\b/.test(ff.html || "") && ff.nav === nav && (ff.shown || []).length > 0 && ff.shown.every((x) => x.o === 1);
      ok(atOnce(s.ff, "navigate"), `member, home from Profile in this tab: the first frame (mb-pre) shows main's content at once (${opacities(s.ff)})`);
      await sleep(1500);
      ok(await m.page.isVisible('main.home a.tile[href="/trending-weight-tracker/"]') && await m.page.isVisible("nav.mb-tabs"), "member, home: the tracker tile and the tab bar once sign-in is known");
      await m.page.reload({ waitUntil: "load" });
      s = await frameAndSheet(m.page);
      ok(atOnce(s.ff, "reload"), `member, home reloaded: the first frame (mb-pre) shows main's content at once, not fading in (${s.ff.nav}: ${opacities(s.ff)})`);
      await sleep(1500);
      await m.page.goto(BASE + "/calorie-calculator-tdee/", { waitUntil: "load" });
      s = await frameAndSheet(m.page);
      const why = s.ff.css && s.ff.t >= s.cssEnd ? "" : "; " + JSON.stringify(await m.page.evaluate(() => {   // on a failure: which loader path the page took
        const l = document.querySelector('link[href="/assets/css/members.css"]');
        return { shell: !!sessionStorage.getItem("bm.mbShell"), token: Object.keys(localStorage).some((k) => /^sb-.+-auth-token/.test(k)),
          linkIn: l ? l.parentElement.tagName : null, html: document.documentElement.className };
      }));
      ok(s.ff.css && s.ff.t >= s.cssEnd, `member, TDEE: the first frame has members.css (frame ${Math.round(s.ff.t)} ms, sheet ${Math.round(s.cssEnd)} ms${why})`);
      await sleep(1500);
      await m.page.fill("#weight", "193"); await m.page.click("#form button[type=submit]"); await sleep(1500);
      ok(await m.page.isVisible(".bm-save.bm-beta"), "member, TDEE: the members beta Save card after Calculate");
      await m.page.goBack({ waitUntil: "load" });
      s = await frameAndSheet(m.page);
      ok(atOnce(s.ff, "back_forward"), `member, home on Back from TDEE: the first frame (mb-pre) shows main's content at once, not fading in (${s.ff.nav}: ${opacities(s.ff)})`);
      await sleep(1500);
      await m.page.goto(BASE + "/calorie-calculator-tdee/", { waitUntil: "load" }); await sleep(1500);
      await m.page.goto(BASE + "/", { waitUntil: "load" });
      s = await frameAndSheet(m.page);
      ok(atOnce(s.ff, "navigate"), `member, home opened again in this tab from TDEE: the first frame (mb-pre) shows main's content at once, not fading in (${opacities(s.ff)})`);
      ok(!m.errors.length, "member: no page errors" + (m.errors.length ? " (" + m.errors[0] + ")" : ""));
      await m.ctx.close();
    }
    { // a signed-out visitor on the test host
      const m = await member(b, { width: 390, height: 844, dpr: 1, signedIn: false });
      await m.ctx.addInitScript(firstFrame);
      await slowSheet(m.ctx);
      for (const p of ["/", "/calorie-calculator-tdee/"]) {
        await m.page.goto(BASE + p, { waitUntil: "load" });
        const s = await frameAndSheet(m.page);
        ok(!s.ff.css && s.cssEnd !== null && s.ff.t < s.cssEnd, `signed out, ${p}: the first frame doesn't wait for members.css (frame ${Math.round(s.ff.t)} ms, sheet ${Math.round(s.cssEnd)} ms)`);
        // the public fade-in stays: the first frame holds main's content back (html.loading), then the reveal animates it in
        const reveal = await m.page.waitForFunction(() => window.__reveal, null, { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => 0);
        ok(/\bloading\b/.test(s.ff.html) && !/\bmb-(on|pre)\b/.test(s.ff.html) && (s.ff.shown || []).length > 0 && s.ff.shown.every((x) => x.o === 0) && reveal > 0,
          `signed out, ${p}: the public fade-in as before (first frame ${s.ff.html}: ${opacities(s.ff)}; the reveal animates ${reveal} of main's children)`);
      }
      await sleep(2000);
      await m.page.fill("#weight", "193"); await m.page.click("#form button[type=submit]"); await sleep(1500);
      ok(await m.page.isVisible(".bm-save.bm-beta"), "signed out, TDEE: the members beta Save card after Calculate (members.js was in before auth.js started)");
      await m.page.click(".bm-save button"); await sleep(1200);
      ok(await m.page.isVisible("dialog[open] .bm-google-wide"), "signed out, TDEE: Save opens the sign-in sheet with Continue with Google");
      ok(!m.errors.length, "signed out: no page errors" + (m.errors.length ? " (" + m.errors[0] + ")" : ""));
      await m.ctx.close();
    }
  } finally {
    await b.close();
  }
  if (process.env.MEASURE) return;
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
