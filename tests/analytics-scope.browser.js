// Analytics scope (D21-A, D22-A): where PostHog loads, what it stores in the browser, and who it identifies.
//   - never on /profile/ (and /profile/character/), /progress-photos/, /body-measurements/, /habits/ (and /habits/demo/):
//     no /ingest request, no analytics.js, window.posthog undefined, signed in or out
//   - the member Weight views (the Weight tab, ?view=logbook, the open log sheet, the Profile → Weight grow): none (W10)
//   - /trending-weight-tracker/: only for signed-out visitors (one page view); never with a session or a Google return;
//     signing in on the page after it loaded sends nothing more, and identify() is never called
//   - still on home and the calculators; ?notrack=1 and Global Privacy Control turn it off
//   - cookieless: no ph_* (or any PostHog) key in localStorage or sessionStorage, no cookie, every event anonymous;
//     keys an earlier version stored are removed on the next visit to any page
// The real posthog-js library (root devDependency, pinned) is served at /ingest/static/array.js; every other /ingest
// request is answered locally and recorded. No network. Needs the site served on BASE (default http://localhost:8765).
// Run: node tests/analytics-scope.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { member, sessionFor, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let DIST;
try { DIST = path.dirname(require.resolve("posthog-js/dist/array.js")); }
catch (e) { console.log("FAIL posthog-js is not installed (npm ci installs the pinned root devDependency)"); process.exit(1); }

const NEVER = ["/profile/", "/profile/character/", "/progress-photos/", "/body-measurements/", "/habits/", "/habits/demo/"];
const CALCS = ["/calorie-calculator-tdee/", "/protein-calculator-1/", "/vo2-max-calculator/", "/1-rep-max-calculator/",
  "/muscle-gain-potential-calculator/", "/how-long-should-i-diet-calculator/", "/where-do-you-rank/", "/supplement-research-index/"];

// The events inside one /ingest capture request (gzip, base64 form or JSON body).
function events(req) {
  const buf = req.postDataBuffer();
  if (!buf || !buf.length) return [];
  let text = null;
  try { text = zlib.gunzipSync(buf).toString("utf8"); } catch (e) { text = buf.toString("utf8"); }
  if (/^data=/.test(text)) text = Buffer.from(decodeURIComponent(text.slice(5)), "base64").toString("utf8");
  try { const j = JSON.parse(text); return Array.isArray(j) ? j : j && Array.isArray(j.batch) ? j.batch : [j]; } catch (e) { return []; }
}
// Routes /ingest on a context: the real library for static files, a local answer (recorded) for everything else.
async function ingest(ctx) {
  const rec = { all: [], scripts: [] };
  ctx.on("request", (r) => { const u = new URL(r.url()); if (/\/assets\/js\/analytics\.js$/.test(u.pathname)) rec.scripts.push(u.pathname); });
  await ctx.route("**/ingest/**", (route) => {
    const r = route.request(), u = new URL(r.url());
    if (u.pathname.startsWith("/ingest/static/")) {
      const f = path.join(DIST, path.basename(u.pathname));
      if (fs.existsSync(f)) return route.fulfill({ contentType: "application/javascript", body: fs.readFileSync(f) });
      return route.fulfill({ status: 404, body: "" });
    }
    rec.all.push({ at: Date.now(), path: u.pathname, events: r.method() === "POST" ? events(r) : [] });
    return route.fulfill({ status: 200, contentType: "application/json", body: u.pathname.includes("flags") ? '{"featureFlags":{}}' : '{"status":1}' });
  });
  return rec;
}
async function plain(b, o = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ctx.addInitScript((gpc) => {
    window.__BM_ANALYTICS_TEST = true;
    if (gpc) Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true });
  }, !!o.gpc);
  await ctx.addInitScript(require("./lib/choices.js").choices);
  const rec = await ingest(ctx);
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, rec, errors };
}
const posthogState = (p) => p.evaluate(() => ({ defined: typeof window.posthog !== "undefined", loaded: !!(window.posthog && window.posthog.__loaded) }));
const pageviews = (rec, since) => rec.all.filter((x) => !since || x.at >= since).reduce((n, x) => n + x.events.filter((e) => e.event === "$pageview").length, 0);
const allEvents = (rec) => rec.all.reduce((a, x) => a.concat(x.events), []);
async function phStorage(ctx) {
  const keys = [];
  for (const p of ctx.pages()) {
    keys.push(...await p.evaluate(() => Object.keys(localStorage).map((k) => "local:" + k).concat(Object.keys(sessionStorage).map((k) => "session:" + k))).catch(() => []));
  }
  return { bad: keys.filter((k) => /^(local|session):(ph_|__ph|_?posthog)/i.test(k)), cookies: await ctx.cookies() };
}
async function waitFor(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(200); } return !!(await fn()); }

(async () => {
  const b = await chromium.launch();

  console.log("1. Member health pages: PostHog never loads, signed out or signed in");
  {
    const s = await plain(b);
    for (const p of NEVER) {
      const n0 = s.rec.all.length, sc0 = s.rec.scripts.length;
      await s.page.goto(BASE + p); await sleep(2500);
      const st = await posthogState(s.page);
      ok(s.rec.all.length === n0 && s.rec.scripts.length === sc0 && !st.defined, "signed out " + p + ": no /ingest request, no analytics.js, window.posthog undefined (path now " + new URL(s.page.url()).pathname + ")");
    }
    await s.ctx.close();
    const m = await member(b, { seed: "established", tester: true, reduced: true });
    const rec = await ingest(m.ctx);
    for (const p of NEVER) {
      const n0 = rec.all.length, sc0 = rec.scripts.length;
      await m.page.goto(BASE + p); await sleep(2500);
      const st = await posthogState(m.page);
      ok(rec.all.length === n0 && rec.scripts.length === sc0 && !st.defined, "signed in " + p + ": no /ingest request, no analytics.js, window.posthog undefined");
    }
    console.log("2. Trending Weight Tracker with a session: nothing loads");
    {
      const n0 = rec.all.length, sc0 = rec.scripts.length;
      await m.page.goto(BASE + "/trending-weight-tracker/"); await sleep(3500);
      const st = await posthogState(m.page);
      ok(await m.page.evaluate(() => !!(window.BMAuth && window.BMAuth.user())), "the tracker is signed in (member view)");
      ok(rec.all.length === n0 && rec.scripts.length === sc0 && !st.defined, "signed in /trending-weight-tracker/: zero /ingest requests, no analytics.js, window.posthog undefined");
    }
    const sto = await phStorage(m.ctx);
    ok(!sto.bad.length, "member pages: no PostHog key in storage" + (sto.bad.length ? ": " + sto.bad.join(", ") : ""));
    await m.ctx.close();
  }

  console.log("3. Trending Weight Tracker signed out: one anonymous page view");
  {
    const m = await member(b, { seed: "established", signedIn: false, reduced: true });
    const rec = await ingest(m.ctx);
    await m.page.goto(BASE + "/trending-weight-tracker/");
    const loaded = await waitFor(async () => (await posthogState(m.page)).loaded, 8000);
    ok(loaded && rec.scripts.length === 1, "signed out: analytics.js loads once and PostHog starts");
    await waitFor(async () => pageviews(rec) >= 1, 8000); await sleep(1500);
    ok(pageviews(rec) === 1, "exactly one page view reaches /ingest (" + pageviews(rec) + ")");
    ok(allEvents(rec).every((e) => (e.properties && e.properties.distinct_id) === "$posthog_cookieless" || e.distinct_id === "$posthog_cookieless"), "every event is cookieless and anonymous (no account id)");

    console.log("4. Signing in on the tracker after analytics loaded: nothing more is sent, no identify()");
    await m.page.evaluate(() => {
      window.__ident = 0; window.__signedInAt = 0;
      const orig = window.posthog.identify;
      window.posthog.identify = function () { window.__ident++; return orig.apply(this, arguments); };
      document.addEventListener("bm:signed-in", () => { window.__signedInAt = Date.now(); });
    });
    await sleep(3500);                                     // anything batched before sign-in has gone by now
    const mark = Date.now();
    const s = sessionFor("11111111-2222-3333-4444-555555555555", "member@example.com");
    await m.page.evaluate((x) => window.BMAuth.client().then((c) => c.auth.setSession({ access_token: x.access_token, refresh_token: x.refresh_token })), s);
    const signed = await waitFor(() => m.page.evaluate(() => window.__signedInAt > 0 && !!(window.BMAuth && window.BMAuth.user())), 8000);
    ok(signed, "bm:signed-in fired and the page is signed in");
    await sleep(1500);
    await m.page.mouse.click(200, 400); await m.page.evaluate(() => { window.posthog.capture("probe_after_sign_in"); window.scrollBy(0, 300); });
    await sleep(4500);
    await m.page.goto(BASE + "/1-rep-max-calculator/"); await sleep(1500);   // a page leave from the tracker
    const after = rec.all.filter((x) => x.at >= mark && x.events.some((e) => (e.properties && e.properties.$current_url || "").includes("/trending-weight-tracker/")));
    const capture = rec.all.filter((x) => x.at >= mark && /\/(e|i\/v0\/e|batch|s|capture)\/?$/.test(x.path) && x.events.some((e) => (e.properties && e.properties.$current_url || "").includes("/trending-weight-tracker/")));
    ok(!after.length && !capture.length, "no /ingest capture or recording request from the tracker after sign-in" + (after.length ? ": " + after.map((x) => x.path + " " + x.events.map((e) => e.event).join("+")).join(", ") : ""));
    await m.ctx.close();
  }
  {
    // identify() spy across the whole flow, checked on the tracker page itself before leaving it
    const m = await member(b, { seed: "established", signedIn: false, reduced: true });
    await ingest(m.ctx);
    await m.page.goto(BASE + "/trending-weight-tracker/");
    await waitFor(async () => (await posthogState(m.page)).loaded, 8000);
    await m.page.evaluate(() => { window.__ident = 0; const o = window.posthog.identify; window.posthog.identify = function () { window.__ident++; return o.apply(this, arguments); }; });
    const s = sessionFor("11111111-2222-3333-4444-555555555555", "member@example.com");
    await m.page.evaluate((x) => window.BMAuth.client().then((c) => c.auth.setSession({ access_token: x.access_token, refresh_token: x.refresh_token })), s);
    await waitFor(() => m.page.evaluate(() => !!(window.BMAuth && window.BMAuth.user())), 8000); await sleep(2000);
    ok(await m.page.evaluate(() => window.__ident === 0 && !!window.BMAuth.user()), "identify() is never called when someone signs in");
    await m.ctx.close();
  }

  console.log("5. Coming back from Google to the tracker: nothing loads");
  {
    const m = await member(b, { seed: "established", signedIn: false, reduced: true });
    const rec = await ingest(m.ctx);
    await m.page.goto(BASE + "/trending-weight-tracker/?code=test-code"); await sleep(3500);
    ok(!rec.all.length && !rec.scripts.length && !(await posthogState(m.page)).defined, "a Google return (?code=) on the tracker: no analytics.js, no /ingest request");
    await m.ctx.close();
  }

  console.log("6. Home and calculators: PostHog still loads, cookieless, anonymous");
  {
    const s = await plain(b);
    for (const p of ["/"].concat(CALCS)) {
      const before = pageviews(s.rec);
      await s.page.goto(BASE + p);
      const loaded = await waitFor(async () => (await posthogState(s.page)).loaded, 8000);
      await waitFor(async () => pageviews(s.rec) > before, 8000);
      ok(loaded && pageviews(s.rec) === before + 1, p + ": PostHog loads and one page view reaches /ingest");
    }
    await s.page.goto(BASE + "/protein-calculator-1/"); await waitFor(async () => (await posthogState(s.page)).loaded, 8000);
    const cfg = await s.page.evaluate(() => ({ mode: window.posthog.config.cookieless_mode, persistence: window.posthog.config.persistence, rec: window.posthog.config.disable_session_recording }));
    ok(cfg.mode === "always" && cfg.rec === true, "config: cookieless_mode 'always', session recording off (" + JSON.stringify(cfg) + ")");
    await s.page.fill("#weight", "180"); await s.page.click("#form button[type=submit]"); await sleep(4500);
    const ev = allEvents(s.rec);
    ok(ev.some((e) => e.event === "calculator_used"), "custom events still arrive (calculator_used)");
    ok(ev.length > 0 && ev.every((e) => ((e.properties && e.properties.distinct_id) || e.distinct_id) === "$posthog_cookieless"), "every event carries the cookieless id, never an account id (" + ev.length + " events)");
    ok(!ev.some((e) => /^\$(identify|create_alias|set)$/.test(e.event)), "no $identify, alias or person-set events");
    const sto = await phStorage(s.ctx);
    ok(!sto.bad.length && !sto.cookies.length, "home and calculators: no ph_* (or any PostHog) key in local or session storage, no cookie" + (sto.bad.length ? ": " + sto.bad.join(", ") : "") + (sto.cookies.length ? " cookies: " + sto.cookies.map((c) => c.name).join(", ") : ""));
    ok(!s.errors.length, "no page errors" + (s.errors.length ? ": " + s.errors[0] : ""));
    await s.ctx.close();
  }

  console.log("7. ?notrack=1 still turns analytics off for this browser, ?track=1 back on");
  {
    const s = await plain(b);
    await s.page.goto(BASE + "/?notrack=1"); await sleep(2500);
    ok(!s.rec.all.length && !(await posthogState(s.page)).defined, "home ?notrack=1: no /ingest request, window.posthog undefined");
    await s.page.goto(BASE + "/calorie-calculator-tdee/"); await sleep(2500);
    ok(!s.rec.all.length && !(await posthogState(s.page)).defined && await s.page.evaluate(() => localStorage.getItem("bm.notrack") === "1"), "later visits stay off (bm.notrack kept)");
    await s.page.goto(BASE + "/?track=1");
    ok(await waitFor(async () => (await posthogState(s.page)).loaded, 8000), "?track=1: analytics loads again");
    await s.ctx.close();
  }

  console.log("8. Global Privacy Control: no analytics anywhere");
  {
    const s = await plain(b, { gpc: true });
    for (const p of ["/", "/calorie-calculator-tdee/", "/trending-weight-tracker/"]) {
      await s.page.goto(BASE + p); await sleep(2500);
      ok(!s.rec.all.length && !s.rec.scripts.length && !(await posthogState(s.page)).defined, "GPC on " + p + ": no analytics.js, no /ingest request");
    }
    await s.ctx.close();
  }

  console.log("9. A returning browser: the visitor id an earlier version stored is removed, on every page");
  {
    const s = await plain(b);
    const seed = () => s.page.evaluate(() => {
      localStorage.setItem("ph_phc_old_posthog", '{"distinct_id":"old-visitor"}');
      localStorage.setItem("__ph_opt_in_out_phc_old", "1");
      sessionStorage.setItem("ph_phc_old_window_id", "w");
      localStorage.setItem("bm.notrack", "0");          // the site's own keys stay
    });
    for (const p of ["/profile/", "/", "/trending-weight-tracker/", "/?notrack=1"]) {
      await s.page.goto(BASE + "/terms/"); await seed();
      await s.page.goto(BASE + p); await sleep(2500);
      const sto = await phStorage(s.ctx);
      const kept = await s.page.evaluate(() => localStorage.getItem("bm.notrack") !== null);
      ok(!sto.bad.length && kept, p + ": no ph_* key left in local or session storage, the site's own keys kept" + (sto.bad.length ? ": " + sto.bad.join(", ") : ""));
    }
    await s.ctx.close();
    const g = await plain(b, { gpc: true });
    await g.page.goto(BASE + "/terms/");
    await g.page.evaluate(() => localStorage.setItem("ph_phc_old_posthog", "{}"));
    await g.page.goto(BASE + "/calorie-calculator-tdee/"); await sleep(1500);
    ok(!(await phStorage(g.ctx)).bad.length, "with Global Privacy Control on: the old ph_* key is removed too");
    await g.ctx.close();
  }

  console.log("10. Member Weight views (W10): the Weight tab, the logbook, the log sheet, the Profile → Weight grow");
  {
    const m = await member(b, { seed: "established" });           // motion on, so the grow runs
    const rec = await ingest(m.ctx), p = m.page;
    const none = async (what) => { const st = await posthogState(p); ok(!rec.all.length && !rec.scripts.length && !st.defined, what + ": no /ingest request, no analytics.js, window.posthog undefined"); };
    await p.goto(BASE + "/trending-weight-tracker/"); await sleep(2500); await none("the Weight tab");
    await p.goto(BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2500); await none("?view=logbook");
    await p.goto(BASE + "/trending-weight-tracker/"); await sleep(2500);
    await p.click(".mb-loggedtop [data-act=sheet]"); await p.waitForSelector("dialog.mb-sheet[open] form", { timeout: 4000 }).catch(() => {}); await sleep(800);
    ok(await p.locator("dialog.mb-sheet[open]").count() === 1, "the log sheet is open"); await none("the open log sheet");
    await p.goto(BASE + "/profile/"); await sleep(2500);
    await p.click("#mb-wcard a.mb-wtop");                    // the card's own link grows it (a tab bar trip doesn't: P11)
    const grew = await p.waitForSelector(".mb-growlayer .mb-grow", { state: "attached", timeout: 4000 }).then(() => true, () => false);
    await sleep(2500);
    ok(grew, "the Profile → Weight grow ran"); await none("after the Profile → Weight grow");
    await m.ctx.close();
  }

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
