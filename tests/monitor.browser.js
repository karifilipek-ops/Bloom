// Error monitor (X4 A1): assets/js/monitor.js and window.BMReport, in a real browser.
//   - an error thrown by an inline <head> script right after monitor.js, and an unhandled rejection, each send exactly
//     one beacon to /api/monitor/report (application/json), with kind, message, source, line, path, area, signed_in
//   - scrubbing: an email becomes [email], a 9-digit number [n]; the page's query and hash never leave the browser
//   - at most 5 reports per page load (a 6th distinct error is not sent; a repeat is sent once)
//   - a same-site script that fails to load is reported, another site's is not; a CSP violation is kind csp-dom
//   - it works on /habits/ and /profile/ (where analytics never loads) and with ?notrack=1
//   - analytics.js registers no error or unhandledrejection listener (errors go only through monitor.js)
//   - BMReport fires from a failed saved-results upload and a failed weigh-in save; no beacon carries the account id,
//     the email or anything typed
//   - a required loader with its own onerror reports itself: the Supabase SDK failing to load (auth.js) sends exactly
//     one 'auth_library' report; the optional /api/habits/env failing to load (layout.js) sends nothing
//   - (P11) Profile's measurements loader: body-data.js failing to load sends exactly one 'measure_library' report
//   - P11, the profile area: an OTP 500, a failed export, a deletion failure, a failed units save and a sign-out that
//     can't remove the session each send exactly one report with their stage; a thrown error on Settings keeps no query
// /api/monitor/report is answered locally (204) and recorded; the stand-in database is tests/members-harness.js.
// No network. Needs the site served on BASE (default http://localhost:8765). Run: node tests/monitor.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { member, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TAG = '<script src="/assets/js/monitor.js"></script>';
const FIELDS = ["kind", "message", "source", "line", "path", "area", "signed_in"];

// Records every beacon on a context: { body, type } (204, nothing echoed).
async function beacons(ctx) {
  const got = [];
  await ctx.route("**/api/monitor/report", (route) => {
    const r = route.request();
    let body = null; try { body = JSON.parse(r.postData() || "null"); } catch (e) { body = { unparsed: r.postData() }; }
    got.push({ body, raw: r.postData() || "", type: r.headers()["content-type"] || "", method: r.method() });
    return route.fulfill({ status: 204, body: "" });
  });
  await ctx.route("https://cdn.invalid/**", (r) => r.abort());
  return got;
}
// Serves the real page at `pathname` with `head` inserted right after the monitor.js tag (and `body` before </body>).
async function inject(ctx, pathname, head, body) {
  await ctx.route((u) => u.pathname === pathname, async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const res = await route.fetch();
    let html = await res.text();
    if (!html.includes(TAG)) throw new Error(pathname + " has no monitor.js tag");
    html = html.replace(TAG, TAG + (head || ""));
    if (body) html = html.replace("</body>", body + "</body>");
    return route.fulfill({ response: res, body: html });
  });
}
async function plainCtx(b) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.posthog={init(){},register(){},capture(){},identify(){},reset(){}};" }));
  const got = await beacons(ctx);
  const page = await ctx.newPage();
  return { ctx, page, got };
}
const shape = (x) => x && FIELDS.every((k) => k in x) && typeof x.signed_in === "boolean" && typeof x.message === "string" && x.message.length <= 200;
const leaks = [];   // every beacon, to check for the account id, email and typed values at the end

(async () => {
  const b = await chromium.launch();

  console.log("1. Inline <head> throw and an unhandled rejection: one beacon each, scrubbed, no query or hash");
  {
    const s = await plainCtx(b);
    await inject(s.ctx, "/calorie-calculator-tdee/",
      '<script>throw new Error("boom for me@x.com order 123456789");</script>' +
      '<script>Promise.reject(new Error("early rejection"));</script>');
    await s.page.goto(BASE + "/calorie-calculator-tdee/?email=me%40x.com&ref=123456789#frag-secret");
    await sleep(2500);
    leaks.push(...s.got);
    const errs = s.got.filter((g) => g.body.kind === "error"), rej = s.got.filter((g) => g.body.kind === "rejection");
    ok(errs.length === 1, "the head throw sent exactly one beacon (" + errs.length + ")");
    ok(rej.length === 1, "the unhandled rejection sent exactly one beacon (" + rej.length + ")");
    ok(s.got.length === 2, "nothing else was sent (" + s.got.length + ": " + s.got.map((g) => g.body.kind + " " + g.body.message).join(" | ") + ")");
    const e = (errs[0] || {}).body || {};
    console.log("    beacon:", JSON.stringify(e));
    ok(s.got.every((g) => shape(g.body)), "every beacon has " + FIELDS.join(", "));
    ok(s.got.every((g) => g.method === "POST" && /^application\/json/.test(g.type)), "POSTed as application/json (" + s.got.map((g) => g.type).join(", ") + ")");
    ok(/\[email\]/.test(e.message) && /\[n\]/.test(e.message) && !/me@x\.com|123456789/.test(e.message), "the email and the 9-digit number are scrubbed: " + e.message);
    ok(e.message === "Error: boom for [email] order [n]", "the message has no 'Uncaught ' prefix");
    ok(e.path === "/calorie-calculator-tdee/" && e.area === "calorie-calculator-tdee" && e.source === "/calorie-calculator-tdee/" && e.line > 0, "path, area and source are the bare path (" + e.path + ", " + e.area + ", " + e.source + ":" + e.line + ")");
    ok(s.got.every((g) => !/email=|ref=|frag-secret|me%40|\?|#/.test(g.raw)), "no query string or hash in any beacon");
    ok(e.signed_in === false, "signed_in is false for a visitor");
    ok(((rej[0] || {}).body || {}).message === "early rejection", "the rejection's message: " + ((rej[0] || {}).body || {}).message);
    await s.ctx.close();
  }

  console.log("2. Limits: at most 5 per page load, a repeat once");
  {
    const s = await plainCtx(b);
    const t = (m) => '<script>setTimeout(function(){throw new Error("' + m + '")},0);</script>';
    await inject(s.ctx, "/protein-calculator-1/", '<script>throw new Error("e1");</script><script>throw new Error("e1");</script>' + t("e2") + t("e3") + t("e4") + t("e5") + t("e6"));
    await s.page.goto(BASE + "/protein-calculator-1/"); await sleep(2500);
    leaks.push(...s.got);
    const msgs = s.got.map((g) => g.body.message);
    ok(s.got.length === 5, "5 beacons for 6 distinct errors (" + msgs.join(", ") + ")");
    ok(!msgs.includes("Error: e6") && msgs.filter((m) => m === "Error: e1").length === 1, "the 6th distinct error is not sent; the repeated e1 is sent once");
    ok(await s.page.evaluate(() => { window.BMReport("late_failure", { stage: "x" }); return true; }) && (await sleep(800), s.got.length === 5), "BMReport after the cap sends nothing");
    await s.ctx.close();
  }

  console.log("3. Resource errors: a same-site script is reported, another site's is not; CSP violations are csp-dom");
  {
    const s = await plainCtx(b);
    await inject(s.ctx, "/vo2-max-calculator/",
      '<script src="/assets/js/no-such-file-x4.js"></script><script src="https://cdn.invalid/lib.js"></script>' +
      '<script>var h=document.createElement("script");h.src="/assets/js/handled-x4.js";h.onerror=function(){};document.head.appendChild(h);</script>' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"img-src 'self' data:\">",
      '<img src="https://images.invalid/p.png?u=me@x.com" alt="">');
    await s.ctx.route("https://images.invalid/**", (r) => r.abort());
    await s.page.goto(BASE + "/vo2-max-calculator/"); await sleep(2500);
    leaks.push(...s.got);
    const all = s.got.map((g) => g.body);
    console.log("    beacons:", JSON.stringify(all));
    const res = all.filter((x) => x.kind === "error");
    ok(res.length === 1 && res[0].source === "/assets/js/no-such-file-x4.js", "one beacon for the missing same-site script, none for cdn.invalid or a script whose loader handles its failure");
    const csp = all.filter((x) => x.kind === "csp-dom");
    ok(csp.length === 1 && csp[0].message === "img-src https://images.invalid", "the blocked image is one csp-dom beacon with only the directive and origin (" + (csp[0] || {}).message + ")");
    await s.ctx.close();
  }

  console.log("4. BMReport keeps only short scalar details");
  {
    const s = await plainCtx(b);
    await s.page.goto(BASE + "/1-rep-max-calculator/"); await sleep(1500);
    ok(s.got.length === 0, "a clean page load sends nothing (" + s.got.length + ")");
    await s.page.evaluate(() => window.BMReport("Weight Save!", { stage: "save me@x.com", status: 503, code: "PGRST301", note: "typed text", user: "11111111-2222" }));
    await sleep(800);
    leaks.push(...s.got);
    const r = (s.got[0] || {}).body || {};
    console.log("    beacon:", JSON.stringify(r));
    ok(r.kind === "report" && r.message === "weight_save_" && r.source === null && r.line === null, "kind report, the name as message, no source or line");
    ok(r.detail && r.detail.status === 503 && r.detail.code === "PGRST301" && r.detail.stage === "save [email]" && Object.keys(r.detail).sort().join() === "code,stage,status", "detail keeps stage (scrubbed), status and code only");
    await s.ctx.close();
  }

  console.log("4b. A page whose first path segment has capitals or odd characters: area is lower-case and sanitised");
  {
    const s = await plainCtx(b);
    await s.ctx.route((u) => u.pathname === "/Profile_X.y/", (route) => route.fulfill({ status: 200, contentType: "text/html",
      body: '<!doctype html><html><head>' + TAG + '<script>throw new Error("area check");</script></head><body></body></html>' }));
    await s.page.goto(BASE + "/Profile_X.y/?a=1"); await sleep(1200);
    leaks.push(...s.got);
    const r = (s.got[0] || {}).body || {};
    console.log("    beacon:", JSON.stringify(r));
    ok(s.got.length === 1 && r.area === "profile_x_y" && r.path === "/Profile_X.y/", "area 'profile_x_y' from /Profile_X.y/ (" + r.area + ")");
    await s.ctx.close();
  }

  // (on the Diet length calculator since main retired the Creatine calculator, PR #9)
  console.log("4c. A URL-encoded email and a relative path's query inside a message are scrubbed");
  {
    const s = await plainCtx(b);
    await inject(s.ctx, "/how-long-should-i-diet-calculator/", '<script>throw new Error("Failed /rest/v1/profiles?email=eq.john%40x.com&id=eq.5");</script>' +
      '<script>Promise.reject(new Error("GET (/api/x#JOHN%40X.COM) failed"));</script>');
    await s.page.goto(BASE + "/how-long-should-i-diet-calculator/"); await sleep(2000);
    leaks.push(...s.got);
    const msgs = s.got.map((g) => g.body.message);
    console.log("    messages:", JSON.stringify(msgs));
    ok(msgs.includes("Error: Failed /rest/v1/profiles"), "'Failed /rest/v1/profiles?email=eq.john%40x.com&id=eq.5' arrives as 'Error: Failed /rest/v1/profiles'");
    ok(msgs.includes("GET (/api/x) failed"), "a hash on a relative path in brackets is dropped too (upper-case %40)");
    ok(s.got.every((g) => !/john|%40|@|email=|id=eq/i.test(g.raw)), "no beacon carries the encoded email or the query");
    await s.ctx.close();
  }

  console.log("5. analytics.js registers no error or unhandledrejection listener (calculator page, real PostHog library)");
  {
    let DIST = null; try { DIST = path.dirname(require.resolve("posthog-js/dist/array.js")); } catch (e) {}
    ok(!!DIST, "posthog-js is installed (the pinned root devDependency)");
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await beacons(ctx);
    await ctx.route("**/ingest/**", (route) => {
      const u = new URL(route.request().url());
      if (u.pathname.startsWith("/ingest/static/") && DIST) {
        const f = path.join(DIST, path.basename(u.pathname));
        if (fs.existsSync(f)) return route.fulfill({ contentType: "application/javascript", body: fs.readFileSync(f) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: u.pathname.includes("flags") ? '{"featureFlags":{}}' : '{"status":1}' });
    });
    await ctx.addInitScript(() => {
      window.__BM_ANALYTICS_TEST = true;
      window.__listeners = [];
      for (const target of [Window.prototype, Document.prototype]) {
        const orig = EventTarget.prototype.addEventListener;
        Object.defineProperty(target, "addEventListener", { configurable: true, writable: true, value: function (type, fn, opt) {
          if (type === "error" || type === "unhandledrejection") window.__listeners.push({ type, on: this === window ? "window" : "document", stack: String(new Error().stack) });
          return orig.call(this, type, fn, opt);
        } });
      }
    });
    const page = await ctx.newPage();
    await page.goto(BASE + "/strength-standards-calculator/");
    const end = Date.now() + 8000;
    while (Date.now() < end && !(await page.evaluate(() => !!(window.posthog && window.posthog.__loaded)))) await sleep(200);
    await sleep(1500);
    const st = await page.evaluate(() => ({ loaded: !!(window.posthog && window.posthog.__loaded), list: window.__listeners }));
    ok(st.loaded, "analytics.js and PostHog loaded on the calculator page");
    ok(st.list.some((l) => /monitor\.js/.test(l.stack) && l.type === "error") && st.list.some((l) => /monitor\.js/.test(l.stack) && l.type === "unhandledrejection"), "the spy sees monitor.js's own error and unhandledrejection listeners");
    const bad = st.list.filter((l) => /analytics\.js|\/ingest\//.test(l.stack));
    ok(!bad.length, "no error or unhandledrejection listener from analytics.js or the PostHog library" + (bad.length ? ": " + bad.map((l) => l.type + " " + l.stack.split("\n")[2]).join(" | ") : ""));
    await ctx.close();
  }

  console.log("6. Member pages without analytics (/habits/, /profile/) and ?notrack=1");
  {
    for (const p of ["/habits/", "/profile/", "/calorie-calculator-tdee/"]) {
      const m = await member(b, { seed: "established", tester: true, reduced: true, dpr: 1 });
      const got = await beacons(m.ctx);
      await inject(m.ctx, p, '<script>throw new Error("member page failure");</script>');
      const q = p === "/calorie-calculator-tdee/" ? "?notrack=1" : "?notrack=1&x=" + m.db.profiles[0].user_id;
      await m.page.goto(BASE + p + q); await sleep(3000);
      leaks.push(...got);
      const e = got.filter((g) => g.body.kind === "error" && g.body.message === "Error: member page failure");
      const ph = await m.page.evaluate(() => typeof window.posthog !== "undefined");
      ok(e.length === 1 && e[0].body.path === p && e[0].body.signed_in === true, p + q.replace(/&x=.*/, "&x=<user id>") + ": one beacon, signed_in true (" + got.map((g) => g.body.kind + ":" + g.body.message).join(", ") + ")");
      if (p !== "/calorie-calculator-tdee/") ok(!ph, p + ": analytics is not on this page, the monitor still reports");
      await m.ctx.close();
    }
  }

  console.log("7. BMReport from a failed saved-results upload");
  {
    const m = await member(b, { seed: "empty", reduced: true, dpr: 1, fail: { "saved_results:POST": 1 } }); const p = m.page;
    const got = await beacons(m.ctx);
    await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(1800);
    await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1300);
    await p.click(".bm-save [data-act=save]"); await sleep(2000);
    leaks.push(...got);
    const r = got.filter((g) => g.body.kind === "report" && g.body.message === "saved_results_upload");
    console.log("    beacons:", got.map((g) => JSON.stringify(g.body)).join(" "));
    ok(m.db.saved_results.length === 0, "the forced failure saved nothing");
    ok(r.length === 1 && r[0].body.detail && r[0].body.detail.stage === "upload" && [undefined, 503].includes(r[0].body.detail.status) && r[0].body.signed_in === true, "one saved_results_upload report (stage upload; status 503 when the error carries one)");
    await m.ctx.close();
  }

  console.log("8. BMReport from a failed weigh-in save (Profile)");
  {
    const m = await member(b, { seed: "notToday", reduced: true, dpr: 1, fail: { "weight_log:POST": 1 } }); const p = m.page;
    const got = await beacons(m.ctx);
    await p.goto(BASE + "/profile/"); await sleep(2400);
    await p.locator("[data-act=log], [data-act=sheet]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form", { timeout: 5000 }); await sleep(700);
    await p.fill("dialog.mb-sheet[open] input[name=w]", "205.6"); await p.fill("#mb-note", "Late dinner"); await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1500);
    leaks.push(...got);
    const r = got.filter((g) => g.body.kind === "report" && g.body.message === "weight_save");
    console.log("    beacons:", got.map((g) => JSON.stringify(g.body)).join(" "));
    ok(await p.locator("dialog.mb-sheet[open] .mb-err:not([hidden])").count() === 1, "the sheet shows the failure");
    ok(r.length === 1 && r[0].body.detail && r[0].body.detail.stage === "save" && [undefined, 503].includes(r[0].body.detail.status) && r[0].body.path === "/profile/", "one weight_save report (stage save) from /profile/");
    await m.ctx.close();
  }

  console.log("8b. A required script load with its own onerror reports itself; an optional one does not");
  {
    // auth.js loads the vendored Supabase SDK on demand with its own onerror, which monitor.js deliberately ignores,
    // so the handler must call BMReport("auth_library"). A signed-in member on /profile/ asks for it straight away.
    const m = await member(b, { seed: "established", reduced: true, dpr: 1 });
    const got = await beacons(m.ctx);
    let blocked = 0;
    await m.ctx.route("**/assets/js/vendor/supabase-js-*.js", (r) => { blocked++; return r.abort(); });
    await m.page.goto(BASE + "/profile/"); await sleep(3000);
    leaks.push(...got);
    const r = got.filter((g) => g.body.kind === "report" && g.body.message === "auth_library");
    console.log("    beacons:", got.map((g) => JSON.stringify(g.body)).join(" "));
    ok(blocked >= 1, "the page asked for the Supabase SDK and the request was aborted (" + blocked + ")");
    ok(r.length === 1 && r[0].body.detail && r[0].body.detail.stage === "load" && r[0].body.path === "/profile/", "exactly one 'auth_library' report (stage load) from /profile/ (" + r.length + ")");
    ok(!got.some((g) => g.body.kind === "error" && /supabase-js/.test(g.body.source || "")), "no generic 'script failed to load' beacon for the SDK (its loader handles the failure)");
    await m.ctx.close();

    // layout.js asks for /api/habits/env with env.onload = env.onerror = authReady: a failure just means no staging
    // database here, so nothing is reported.
    const s = await plainCtx(b);
    let envHits = 0;
    await s.ctx.route("**/api/habits/env", (route) => { envHits++; return route.abort(); });
    await s.page.goto(BASE + "/calorie-calculator-tdee/"); await sleep(2500);
    leaks.push(...s.got);
    ok(envHits >= 1, "the calculator page asked for /api/habits/env and the request was aborted (" + envHits + ")");
    ok(s.got.length === 0, "the optional /api/habits/env failure sent no beacon (" + s.got.map((g) => g.body.kind + ":" + g.body.message).join(", ") + ")");
    await s.ctx.close();
    // PostHog's /ingest/static/array.js is optional too: a content blocker stopping it must not reach client_errors.
    const q = await plainCtx(b);
    await q.ctx.addInitScript(() => { window.__BM_ANALYTICS_TEST = true; });   // analytics.js loads on localhost only in tests
    let phHits = 0;
    await q.ctx.route("**/ingest/static/array.js", (route) => { phHits++; return route.abort(); });
    await q.page.goto(BASE + "/calorie-calculator-tdee/"); await sleep(2500);
    leaks.push(...q.got);
    ok(phHits >= 1, "the calculator page asked for /ingest/static/array.js and the request was aborted (" + phHits + ")");
    ok(q.got.length === 0, "a blocked PostHog library sent no beacon (" + q.got.map((g) => g.body.kind + ":" + g.body.message).join(", ") + ")");
    await q.ctx.close();
  }

  console.log("8c. (P11) Profile's measurements loader: body-data.js failing to load sends one 'measure_library' report");
  {
    // profile.js loads body-data.js, then measure-panel.js, with its own onerror (which monitor.js ignores), when the
    // old /profile/?open=measurements link is opened on the staging site; the handler must call BMReport itself.
    const m = await member(b, { seed: "established", reduced: true, dpr: 1 });
    const got = await beacons(m.ctx);
    let blocked = 0;
    await m.ctx.route("**/assets/js/body-data.js*", (r) => { blocked++; return r.abort(); });
    await m.page.goto(BASE + "/profile/?open=measurements"); await sleep(3000);
    leaks.push(...got);
    const r = got.filter((g) => g.body.kind === "report" && g.body.message === "measure_library");
    console.log("    beacons:", got.map((g) => JSON.stringify(g.body)).join(" "));
    ok(blocked >= 1, "the page asked for body-data.js and the request was aborted (" + blocked + ")");
    ok(r.length === 1 && r[0].body.detail && r[0].body.detail.stage === "load" && r[0].body.path === "/profile/", "exactly one 'measure_library' report (stage load) from /profile/ (" + r.length + ")");
    ok(!got.some((g) => g.body.kind === "error" && /body-data/.test(g.body.source || "")), "no generic 'script failed to load' beacon for body-data.js (its loader handles the failure)");
    ok(/Couldn't open measurements\. Check your connection and try again\./.test(await m.page.textContent("body")), "the member still sees 'Couldn't open measurements. Check your connection and try again.'");
    await m.ctx.close();
  }

  // P11 (profile area): each profile failure point sends exactly one report through BMReport, with the area, step or
  // stage and HTTP status only: never the email, the account id or anything typed (section 9 checks all of these too).
  console.log("10. Profile area reports (P11): sign-in, export, deletion, units, sign-out, a thrown error on Settings");
  {
    const SB = "https://bmreview.supabase.co";
    const reportsOf = (got, name) => got.filter((g) => g.body.kind === "report" && g.body.message === name);
    const show = (got) => got.map((g) => JSON.stringify(g.body)).join(" ");
    // a) the email code: the sign-in service answers 500 after 'me@x.com' is typed
    {
      const m = await member(b, { signedIn: false, seed: "empty", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await p.route(SB + "/auth/v1/otp**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"code":500,"msg":"upstream down"}' }));
      await p.goto(BASE + "/profile/"); await p.waitForSelector(".pf-signin .bm-signin", { timeout: 15000 }); await sleep(400);
      await p.click('.pf-signin [data-si="open"]'); await p.fill(".pf-signin input[type=email]", "me@x.com");
      await p.click('.pf-signin [data-si="send"]'); await sleep(2500);
      leaks.push(...got);
      const r = reportsOf(got, "signin");
      console.log("    beacons:", show(got));
      ok(r.length === 1 && r[0].body.area === "profile" && r[0].body.detail && r[0].body.detail.status === 500 && r[0].body.detail.stage === "otp_send" && !got.some((g) => /me@x\.com|me%40x/.test(g.raw)),
        "an OTP 500 after typing 'me@x.com': exactly one 'signin' report (area profile, stage otp_send, status 500), no email in any beacon");
      await m.ctx.close();
    }
    // b) Download my data: a read fails
    {
      const m = await member(b, { seed: "established", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await p.goto(BASE + "/profile/?view=privacy"); await sleep(2400);
      m.setFail({ "weight_log:GET": { fail: 1, status: 500 } });
      await p.click("[data-act=export]"); await sleep(1800);
      leaks.push(...got);
      const r = reportsOf(got, "export");
      console.log("    beacons:", show(got));
      ok(r.length === 1 && r[0].body.path === "/profile/" && r[0].body.detail && Object.keys(r[0].body.detail).join() === "status", "a failed export: exactly one 'export' report from /profile/, with the status only (" + JSON.stringify(r.map((x) => x.body.detail)) + ")");
      await m.ctx.close();
    }
    // c) account deletion: a definite refusal (one try); a server stage failing twice (the automatic second try).
    //    The monitor sends each report name once per page, so the retry has its own name and the stage still arrives.
    for (const [plan, want, what] of [
      [[{ status: 401, body: { error: "unauthorized" } }], '["account_delete:unauthorized:401"]', "a refused deletion"],
      [[{ status: 502, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } }], '["account_delete_retry:retry:502","account_delete:delete_failed:502"]', "delete_failed on both tries"]]) {
      const m = await member(b, { seed: "established", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await p.goto(BASE + "/profile/?view=settings"); await sleep(2400);
      await p.click("[data-act=delete]"); await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }); await sleep(400);
      await p.fill("dialog.mb-sheet[open] #pf-confirm", "DELETE");
      m.api.plan.push(...plan);
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await sleep(3500);
      leaks.push(...got);
      const r = got.filter((g) => g.body.kind === "report" && /^account_delete/.test(g.body.message)).map((g) => g.body.message + ":" + g.body.detail.stage + ":" + g.body.detail.status);
      console.log("    beacons:", show(got));
      ok(JSON.stringify(r) === want && reportsOf(got, "account_delete").length === 1, what + ": exactly one 'account_delete' report, with its stage (" + r.join(", ") + ")");
      await m.ctx.close();
    }
    // d) the units switch: the save fails
    {
      const m = await member(b, { seed: "established", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await p.goto(BASE + "/profile/?view=settings"); await sleep(2400);
      m.setFail({ "profiles:POST": { fail: 1, status: 500 }, "profiles:PATCH": { fail: 1, status: 500 } });
      await p.click("[data-unit=kg]"); await sleep(1800);
      leaks.push(...got);
      const r = reportsOf(got, "units_save");
      console.log("    beacons:", show(got));
      ok(r.length === 1 && r[0].body.path === "/profile/" && r[0].body.detail && JSON.stringify(Object.keys(r[0].body.detail)) === '["status"]' && r[0].body.detail.status === 500, "a failed units save: exactly one 'units_save' report with its status (" + JSON.stringify(r.map((x) => x.body.detail)) + ")");
      await m.ctx.close();
    }
    // e) sign-out: the session can't be removed from this browser (the honest 'Couldn't sign out')
    {
      const m = await member(b, { seed: "established", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await p.goto(BASE + "/profile/?view=settings"); await sleep(2400);
      await p.evaluate(() => { const rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function (x) { if (/^sb-.*-auth-token$/.test(x)) return; return rm.call(this, x); }; });
      await p.click(".mb-btn[data-act=out]"); await sleep(1800);
      leaks.push(...got);
      const r = reportsOf(got, "signout");
      console.log("    beacons:", show(got));
      ok(r.length === 1 && r[0].body.detail && r[0].body.detail.stage === "failed", "a sign-out that leaves the session here: exactly one 'signout' report, stage failed (" + JSON.stringify(r.map((x) => x.body.detail)) + ")");
      await m.ctx.close();
    }
    // f) a thrown error on /profile/?view=settings&x=secret: the path without the query, nothing of the query or account
    {
      const m = await member(b, { seed: "established", reduced: true, dpr: 1 }); const p = m.page;
      const got = await beacons(m.ctx);
      await inject(m.ctx, "/profile/", '<script>throw new Error("settings page failure");</script>');
      await p.goto(BASE + "/profile/?view=settings&x=secret"); await sleep(2800);
      leaks.push(...got);
      const e = got.filter((g) => g.body.kind === "error" && g.body.message === "Error: settings page failure");
      console.log("    beacons:", show(got));
      ok(e.length === 1 && e[0].body.path === "/profile/" && !got.some((g) => /x=secret|secret|view=settings|member@example\.com|\d{7,}/.test(g.raw)),
        "a thrown error on /profile/?view=settings&x=secret: exactly one beacon, path '/profile/', no query, no email, no long digit run");
      ok(await p.evaluate(() => typeof window.posthog === "undefined"), "/profile/ has no analytics (D21-A) and the monitor still reports");
      await m.ctx.close();
    }
  }

  console.log("9. No beacon carries the account id, the email or anything typed");
  {
    const uid = "11111111-2222-3333-4444-555555555555";
    const banned = [uid, "11111111", "member@example.com", "me@x.com", "123456789", "205.6", "Late dinner", "typed text", "193"];
    const hits = leaks.filter((g) => banned.some((s) => g.raw.includes(s)));
    ok(leaks.length >= 10, "checked " + leaks.length + " beacons");
    ok(!hits.length, "none contains the user id, email or typed values" + (hits.length ? ": " + hits.map((h) => h.raw).join(" | ") : ""));
    ok(leaks.every((g) => Object.keys(g.body).every((k) => FIELDS.includes(k) || k === "detail")), "no field outside the schema (" + FIELDS.join(", ") + ", detail)");
  }

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
