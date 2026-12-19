// Live smoke test: read-only checks of the deployed site (X1, X5 and P10's live checks in one file).
//   node tests/live-smoke.browser.js            (npm run test:live)
// It is in no browser shard: it talks to the real site, so CI never runs it. The ops-watch workflow runs it after
// each Production deployment (or on demand), and the session runs it after each deploy.
//
// Env:
//   BASE                  site to check (default https://www.bodymath.io)
//   LIVE_EXPECT_HEADERS=1 also assert the X5 security headers (X-Frame-Options, nosniff, Referrer-Policy,
//                         Permissions-Policy, CSP-Report-Only with the /api/monitor/csp report endpoint). Off by
//                         default because today's live site sends only HSTS; turn it on (repository variable
//                         LIVE_EXPECT_HEADERS in GitHub) once the X5 headers have shipped to production.
//   LIVE_LAUNCHED=1       post-launch mode: accounts are on (sign-in UI present), /api/health answers {ok:true}, and
//                         the Terms and consumer health data pages exist. Without it (pre-launch) it asserts the
//                         accounts switch is off on a plain visit and the pages make no request to any supabase.co
//                         host.
//   LIVE_EXPECT_HOTFIX=1  pre-launch only: also run X1's override checks (?accounts=1 and a stale bm.accounts value in
//                         localStorage keep the switch off on public hosts). Off by default; turn it on (repository
//                         variable LIVE_EXPECT_HOTFIX in GitHub) once the X1 hotfix is deployed to production.
//
// Read-only: only GET requests and page loads. Analytics (/ingest, PostHog) and the error beacon are answered
// locally so the run leaves no trace in either, and any supabase.co request is recorded and blocked.
"use strict";
const { chromium, request } = require("playwright");

const BASE = (process.env.BASE || "https://www.bodymath.io").replace(/\/$/, "");
const ALIAS = "https://trainbloom-calculators.vercel.app";
const EXPECT_HEADERS = process.env.LIVE_EXPECT_HEADERS === "1";
const LAUNCHED = process.env.LIVE_LAUNCHED === "1";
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

async function pageCase(b, label, url, expectAccounts, seed = true) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const sb = [], errors = [];
  // A stale override left by an older version of the site must not turn accounts on.
  if (seed) await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("bm.accounts", "1"); sessionStorage.setItem("seeded", "1"); } } catch (e) {} });
  await ctx.route(/^https:\/\/[^/]*supabase\.co\//, (route) => { sb.push(route.request().method() + " " + route.request().url().split("?")[0]); route.abort(); });
  await ctx.route(/\/ingest\/|posthog\.com|\/api\/monitor\//, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  let res = null;
  try { res = await page.goto(url, { waitUntil: "load", timeout: 45000 }); } catch (e) { ok(false, `${label}: page loads (${e.message.split("\n")[0]})`); await ctx.close(); return; }
  await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
  await sleep(1500);
  const s = await page.evaluate(() => ({
    on: window.BM_ACCOUNTS_ON,
    key: (() => { try { return localStorage.getItem("bm.accounts"); } catch (e) { return "error"; } })(),
    acct: !!document.querySelector(".bm-acct"),
    google: /Continue with Google/.test(document.body.innerText),
    host: location.host,
  }));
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
  await ctx.close();
}

(async () => {
  console.log(`live smoke: ${BASE} (${LAUNCHED ? "post-launch" : "pre-launch"} mode; X5 header assertions ${EXPECT_HEADERS ? "on" : "off (LIVE_EXPECT_HEADERS not set)"}; X1 override checks ${EXPECT_HOTFIX ? "on" : "off (LIVE_EXPECT_HOTFIX not set)"})`);
  const api = await request.newContext();
  const b = await chromium.launch();
  try {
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

    console.log("- internal files are not deployed");
    for (const p of NOT_DEPLOYED) {
      const r = await get(api, BASE + p);
      ok(r.status() === 404, `GET ${p} -> 404 (${r.status()})`);
    }

    if (LAUNCHED) {
      console.log("- post-launch");
      for (const p of ["/terms/", "/consumer-health-data/"]) {
        const r = await get(api, BASE + p);
        ok(r.status() === 200, `GET ${p} -> 200 (${r.status()})`);
      }
      const hr = await get(api, BASE + "/api/health");
      let body = null; try { body = JSON.parse(await hr.text()); } catch (e) {}
      ok(hr.status() === 200 && body && body.ok === true, `GET /api/health -> 200 {ok:true} (${hr.status()} ${JSON.stringify(body)})`);
      ok(body && Object.keys(body).join(",") === "ok", "unauthenticated /api/health shows only {ok}");
      await pageCase(b, "home", BASE + "/", true);
      await pageCase(b, "calculator", BASE + "/protein-calculator-1/", true);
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
})();
