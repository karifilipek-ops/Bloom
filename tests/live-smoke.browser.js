// Live smoke test: read-only checks of the deployed site (X1, X5 and P10's live checks in one file).
//   node tests/live-smoke.browser.js
// It is in no browser shard: it talks to the real site, so CI never runs it. The ops-watch workflow runs it after
// each push to main once Vercel reports the deployment ready (or on demand), and the session runs it after each deploy.
//
// Env:
//   BASE                  site to check (default https://www.bodymath.io)
//   LIVE_EXPECT_HEADERS=1 also assert the X5 security headers (X-Frame-Options, nosniff, Referrer-Policy,
//                         Permissions-Policy, CSP-Report-Only with the /api/monitor/csp report endpoint). Off by
//                         default because today's live site sends only HSTS; turn it on (repository variable
//                         LIVE_EXPECT_HEADERS in GitHub) once the X5 headers have shipped to production.
//   LIVE_LAUNCHED         unset (the default): the mode is read from the live site itself. It is post-launch when
//                         GET /profile/ answers 200 (the launch removes the pre-launch redirect to /) or a plain visit
//                         to the home page has BM_ACCOUNTS_ON true; otherwise pre-launch. So the launch deploy's own
//                         smoke run checks the launched site, whatever the order of the launch steps.
//                         LIVE_LAUNCHED=1 forces post-launch mode (ops-watch sets it once the repository variable
//                         OPS_PRODUCTION_LIVE is 'true'); LIVE_LAUNCHED=0 forces pre-launch mode.
//                         Post-launch: accounts are on (sign-in UI present), /profile/ answers 200, /api/health
//                         answers {ok:true}, and the Terms and consumer health data pages exist. Pre-launch: the
//                         accounts switch is off on a plain visit and the pages make no request to any supabase.co
//                         host.
//                         P10 adds post-launch: /profile/ shows the sign-in panel, the account menu offers Google and
//                         'Continue with email', the legal pages answer 200 and are in the signed-out footer, no console
//                         errors, and ?accounts=1 changes nothing.
//   LIVE_EXPECT_HOTFIX=1  pre-launch only: also run X1's override checks (?accounts=1 and a stale bm.accounts value in
//                         localStorage keep the switch off on public hosts). Off by default; turn it on (repository
//                         variable LIVE_EXPECT_HOTFIX in GitHub) once the X1 hotfix is deployed to production.
//
// Read-only: only GET requests and page loads. Analytics (/ingest, PostHog) and the error beacon are answered
// locally so the run leaves no trace in either, and any supabase.co request is recorded and blocked.
"use strict";
const BASE = (process.env.BASE || "https://www.bodymath.io").replace(/\/$/, "");
const ALIAS = "https://trainbloom-calculators.vercel.app";
const EXPECT_HEADERS = process.env.LIVE_EXPECT_HEADERS === "1";
const EXPECT_HOTFIX = process.env.LIVE_EXPECT_HOTFIX === "1";
const CALCULATORS = ["/protein-calculator-1/", "/calorie-calculator-tdee/", "/1-rep-max-calculator/", "/creatine-calculator/",
  "/how-long-should-i-diet-calculator/", "/muscle-gain-potential-calculator/", "/strength-standards-calculator/", "/vo2-max-calculator/"];
const NOT_DEPLOYED = ["/docs/ops.md", "/docs/launch-runbook.md"];

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(api, url) {
  try { return await api.get(url, { maxRedirects: 0, timeout: 30000 }); } catch (e) { return { status: () => 0, headers: () => ({}), text: async () => "", error: e.message.split("\n")[0] }; }
}

// Pre- or post-launch mode. env: the LIVE_LAUNCHED value; signals: what the live site showed (profileStatus, the
// HTTP status of GET /profile/ without following redirects; accountsOn, BM_ACCOUNTS_ON on a plain home visit).
function decideLaunch(env, signals) {
  if (env === "1") return { launched: true, how: "forced by LIVE_LAUNCHED=1" };
  if (env === "0") return { launched: false, how: "forced by LIVE_LAUNCHED=0" };
  const s = signals || {};
  return { launched: s.profileStatus === 200 || s.accountsOn === true,
    how: `read from the site: GET /profile/ ${s.profileStatus}, BM_ACCOUNTS_ON ${s.accountsOn}` };
}

// Loads a page read-only (supabase.co blocked and recorded, analytics answered locally) and reads the accounts state.
async function visit(b, url, seed) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const sb = [], errors = [];
  // A stale override left by an older version of the site must not turn accounts on.
  if (seed) await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("bm.accounts", "1"); sessionStorage.setItem("seeded", "1"); } } catch (e) {} });
  await ctx.route(/^https:\/\/[^/]*supabase\.co\//, (route) => { sb.push(route.request().method() + " " + route.request().url().split("?")[0]); route.abort(); });
  await ctx.route(/\/ingest\/|posthog\.com|\/api\/monitor\//, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  let res = null;
  try { res = await page.goto(url, { waitUntil: "load", timeout: 45000 }); } catch (e) { await ctx.close(); return { error: e.message.split("\n")[0] }; }
  await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
  await sleep(1500);
  const s = await page.evaluate(() => ({
    on: window.BM_ACCOUNTS_ON,
    key: (() => { try { return localStorage.getItem("bm.accounts"); } catch (e) { return "error"; } })(),
    acct: !!document.querySelector(".bm-acct"),
    google: /Continue with Google/.test(document.body.innerText),
    host: location.host,
  }));
  await ctx.close();
  return { res, s, sb, errors };
}

async function pageCase(b, label, url, expectAccounts, seed = true) {
  const v = await visit(b, url, seed);
  if (v.error) { ok(false, `${label}: page loads (${v.error})`); return; }
  const { res, s, sb, errors } = v;
  ok(res && res.status() === 200, `${label}: status 200 (${res && res.status()})`);
  if (expectAccounts) {
    ok(s.on === true, `${label}: BM_ACCOUNTS_ON is true (${s.on})`);
    ok(s.acct, `${label}: the account / sign-in button is present`);
  } else {
    ok(s.on === false, `${label}: BM_ACCOUNTS_ON is false (${s.on})`);
    ok(s.key === null, `${label}: no bm.accounts override is kept` + (seed ? " (a stale one was seeded)" : ""));
    ok(!s.acct && !s.google, `${label}: no account button and no 'Continue with Google'`);
    ok(sb.length === 0, `${label}: no supabase.co request` + (sb.length ? ` (${sb.slice(0, 3).join(", ")})` : ""));
  }
  ok(errors.length === 0, `${label}: no uncaught page errors` + (errors.length ? ` (${errors[0]})` : ""));
}

// P10, post-flip (only in post-launch mode): /profile/ answers 200 with the sign-in panel; the account menu shows Google
// and 'Continue with email'; /privacy/, /consumer-health-data/ and /terms/ answer 200 and are linked from the signed-out
// footer on the home page and on a calculator; no console errors; ?accounts=1 changes nothing. Read-only page loads with
// supabase.co blocked and analytics answered locally, as in visit(). opts.setup(ctx) is a hook for an offline check.
const LEGAL = ["/privacy/", "/consumer-health-data/", "/terms/"];
async function p10Launched(b, base, opts = {}) {
  const open = async (url) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const consoleErrors = [];
    await ctx.route(/^https:\/\/[^/]*supabase\.co\//, (route) => route.abort());
    await ctx.route(/\/ingest\/|posthog\.com|\/api\/monitor\//, (route) => route.fulfill({ status: 204, body: "" }));
    if (opts.setup) await opts.setup(ctx);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 160)));
    page.on("console", (m) => { if (m.type() === "error" && !/supabase\.co|\/ingest\/|posthog/.test((m.location() || {}).url || "")) consoleErrors.push(m.text().slice(0, 160)); });
    let res = null, error = null;
    try { res = await page.goto(url, { waitUntil: "load", timeout: 45000 }); } catch (e) { error = e.message.split("\n")[0]; }
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
    await sleep(1500);
    return { ctx, page, res, error, consoleErrors };
  };
  console.log("- post-launch (P10): /profile/, the account menu, legal pages in the footer, ?accounts=1");
  {
    const v = await open(base + "/profile/");
    const panel = v.error ? false : await v.page.locator(".pf-signin .bm-signin").count() > 0;
    ok(!v.error && v.res && v.res.status() === 200 && panel, `/profile/: 200 with the sign-in panel (${v.error || (v.res && v.res.status())}, panel ${panel})`);
    ok(!v.consoleErrors.length, "/profile/: no console errors" + (v.consoleErrors.length ? ` (${v.consoleErrors[0]})` : ""));
    await v.ctx.close();
  }
  for (const p of LEGAL) {
    const v = await open(base + p);
    ok(!v.error && v.res && v.res.status() === 200, `${p}: 200 (${v.error || (v.res && v.res.status())})`);
    await v.ctx.close();
  }
  const state = {};
  for (const [label, path] of [["home", "/"], ["calculator", "/protein-calculator-1/"]]) {
    const v = await open(base + path);
    if (v.error) { ok(false, `${label}: page loads (${v.error})`); await v.ctx.close(); continue; }
    const foot = await v.page.evaluate(() => [...document.querySelectorAll("footer a[href]")].map((a) => new URL(a.getAttribute("href"), location.href).pathname));
    const missing = LEGAL.filter((x) => !foot.includes(x));
    ok(!missing.length, `${label}: the signed-out footer links ${LEGAL.join(", ")}` + (missing.length ? ` (missing ${missing.join(", ")})` : ""));
    let menu = "";
    if (await v.page.locator(".bm-acct-btn").count()) {
      await v.page.click(".bm-acct-btn").catch(() => {});
      await v.page.waitForSelector(".bm-acct-menu:not([hidden])", { timeout: 5000 }).catch(() => {});
      menu = (await v.page.textContent(".bm-acct-menu").catch(() => "")) || "";
    }
    ok(/Continue with Google/.test(menu) && /Continue with email/i.test(menu), `${label}: the account menu shows Google and 'Continue with email'`);
    ok(!v.consoleErrors.length, `${label}: no console errors` + (v.consoleErrors.length ? ` (${v.consoleErrors[0]})` : ""));
    state[label] = await v.page.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, acct: !!document.querySelector(".bm-acct"), enabled: !!(window.BMAuth && window.BMAuth.enabled) }));
    await v.ctx.close();
    const w = await open(base + path + "?accounts=1");
    if (w.error) { ok(false, `${label} ?accounts=1: page loads (${w.error})`); await w.ctx.close(); continue; }
    const s2 = await w.page.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, acct: !!document.querySelector(".bm-acct"), enabled: !!(window.BMAuth && window.BMAuth.enabled), key: (() => { try { return localStorage.getItem("bm.accounts"); } catch (e) { return "error"; } })() }));
    const key = s2.key; delete s2.key;
    ok(JSON.stringify(s2) === JSON.stringify(state[label]) && key === null, `${label} ?accounts=1: nothing changes and no bm.accounts is kept (${JSON.stringify(s2)})`);
    await w.ctx.close();
  }
}

async function main() {
  const { chromium, request } = require("playwright");
  const api = await request.newContext();
  const b = await chromium.launch();
  try {
    let signals = {};
    if (process.env.LIVE_LAUNCHED !== "1" && process.env.LIVE_LAUNCHED !== "0") {
      const v = await visit(b, BASE + "/", false);
      signals = { profileStatus: (await get(api, BASE + "/profile/")).status(), accountsOn: v.s ? v.s.on : undefined };
    }
    const mode = decideLaunch(process.env.LIVE_LAUNCHED, signals);
    const LAUNCHED = mode.launched;
    console.log(`live smoke: ${BASE} (${LAUNCHED ? "post-launch" : "pre-launch"} mode, ${mode.how}; X5 header assertions ${EXPECT_HEADERS ? "on" : "off (LIVE_EXPECT_HEADERS not set)"}; X1 override checks ${EXPECT_HOTFIX ? "on" : "off (LIVE_EXPECT_HOTFIX not set)"})`);

    console.log("- pages answer 200");
    for (const p of ["/", ...CALCULATORS, "/privacy/"]) {
      const r = await get(api, BASE + p);
      ok(r.status() === 200, `GET ${p} -> 200 (${r.status()}${r.error ? ", " + r.error : ""})`);
    }
    const home = await get(api, BASE + "/");
    ok(/bodymath/i.test(await home.text()), "the home page mentions Bodymath");

    console.log("- security headers");
    for (const p of ["/", "/protein-calculator-1/"]) {
      const h = (await get(api, BASE + p)).headers();
      ok(/max-age=\d{7,}/.test(h["strict-transport-security"] || ""), `${p}: Strict-Transport-Security with a long max-age (${h["strict-transport-security"]})`);
      if (!EXPECT_HEADERS) continue;
      ok((h["x-content-type-options"] || "").toLowerCase() === "nosniff", `${p}: X-Content-Type-Options nosniff (${h["x-content-type-options"]})`);
      ok((h["x-frame-options"] || "").toUpperCase() === "DENY", `${p}: X-Frame-Options DENY (${h["x-frame-options"]})`);
      ok(h["referrer-policy"] === "strict-origin-when-cross-origin", `${p}: Referrer-Policy strict-origin-when-cross-origin (${h["referrer-policy"]})`);
      ok(/camera=\(self\)/.test(h["permissions-policy"] || "") && /microphone=\(\)/.test(h["permissions-policy"] || ""), `${p}: Permissions-Policy camera=(self), microphone=() (${h["permissions-policy"]})`);
      const cspro = h["content-security-policy-report-only"] || "";
      ok(/frame-ancestors 'none'/.test(cspro) && /report-uri \/api\/monitor\/csp/.test(cspro), `${p}: CSP-Report-Only with frame-ancestors 'none' and report-uri /api/monitor/csp`);
      ok(/\/api\/monitor\/csp/.test(h["reporting-endpoints"] || ""), `${p}: Reporting-Endpoints names /api/monitor/csp (${h["reporting-endpoints"]})`);
    }

    // P8: member pages can't be framed. Before launch they redirect to / and the redirect itself carries the global
    // headers; after launch they answer 200 with Referrer-Policy same-origin on top.
    if (EXPECT_HEADERS) {
      console.log("- member pages (P8)");
      for (const p of ["/profile/", "/trending-weight-tracker/"]) {
        const r = await get(api, BASE + p), h = r.headers();
        const csp = (h["content-security-policy"] || "") + ";" + (h["content-security-policy-report-only"] || "");
        ok((h["x-frame-options"] || "").toUpperCase() === "DENY" && /frame-ancestors 'none'/.test(csp), `${p} (${r.status()}): X-Frame-Options DENY and a CSP with frame-ancestors 'none'`);
        if (LAUNCHED) ok(r.status() === 200 && h["referrer-policy"] === "same-origin", `${p}: 200 with Referrer-Policy same-origin (${r.status()}, ${h["referrer-policy"]})`);
        else ok([302, 307, 308].includes(r.status()), `${p}: redirects before launch (${r.status()})`);
      }
    }

    console.log("- internal files are not deployed");
    for (const p of NOT_DEPLOYED) {
      const r = await get(api, BASE + p);
      ok(r.status() === 404, `GET ${p} -> 404 (${r.status()})`);
    }

    if (LAUNCHED) {
      console.log("- post-launch");
      for (const p of ["/terms/", "/consumer-health-data/", "/profile/"]) {
        const r = await get(api, BASE + p);
        ok(r.status() === 200, `GET ${p} -> 200 (${r.status()})`);
      }
      const hr = await get(api, BASE + "/api/health");
      let body = null; try { body = JSON.parse(await hr.text()); } catch (e) {}
      ok(hr.status() === 200 && body && body.ok === true, `GET /api/health -> 200 {ok:true} (${hr.status()} ${JSON.stringify(body)})`);
      ok(body && Object.keys(body).join(",") === "ok", "unauthenticated /api/health shows only {ok}");
      await pageCase(b, "home", BASE + "/", true);
      await pageCase(b, "calculator", BASE + "/protein-calculator-1/", true);
      await p10Launched(b, BASE);
    } else {
      console.log("- pre-launch: accounts switch off, no Supabase traffic");
      await pageCase(b, "home, plain visit", BASE + "/", false, false);
      if (EXPECT_HOTFIX) {
        await pageCase(b, "home ?accounts=1", BASE + "/?accounts=1", false);
        await pageCase(b, "calculator ?accounts=1", BASE + "/protein-calculator-1/?accounts=1", false);
      }
      if (EXPECT_HOTFIX && BASE === "https://www.bodymath.io") {
        const r = await get(api, ALIAS + "/?accounts=1");
        if (r.status() === 308 || r.status() === 301) ok(/^https:\/\/www\.bodymath\.io\//.test(r.headers()["location"] || ""), `alias redirects to www (${r.headers()["location"]})`);
        else await pageCase(b, "alias ?accounts=1", ALIAS + "/?accounts=1", false);
      }
    }
  } catch (e) {
    ok(false, "unexpected error: " + e.message.split("\n")[0]);
  } finally {
    await b.close();
    await api.dispose();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

module.exports = { decideLaunch, p10Launched, counts: () => ({ pass, fail }) };
if (require.main === module) main().catch((e) => { console.log("  FAIL unexpected error: " + String(e && e.message || e).split("\n")[0]); process.exit(1); });
