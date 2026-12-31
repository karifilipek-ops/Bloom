// Browser tests: the TEST SITE on the staging database, and the body measurements page.
//   python3 -m http.server 8765 (in the repo), then node tests/staging-site.browser.js
// Both Supabase projects are replaced by fakes; nothing real is contacted. /api/habits/env is answered by the test.
const { chromium, devices } = require("playwright");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
const BASE = process.env.BASE || "http://localhost:8765";
const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
const STG = "https://stagingtestref.supabase.co";
const UID = "11111111-2222-3333-4444-555555555555";
const PREVIEW = "https://trainbloom-calculators-git-p8-check-bloom-f5b2.vercel.app";   // a Vercel preview URL (not staging)
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig";
const session = { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
  user: { id: UID, aud: "authenticated", role: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: { given_name: "Tony" }, created_at: new Date().toISOString() } };
const ENV_ON = `window.BM_HABITS_ENV = {"enabled":true,"supabaseUrl":"${STG}","supabaseKey":"sb_publishable_test","vapidPublicKey":null,"pushReady":false};`;
const ENV_OFF = 'window.BM_HABITS_ENV = {"enabled":false,"reason":"host"};';
const d0 = new Date(); const iso = (off) => { const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - off); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

// a fake Supabase (REST + auth + XP); XP goes up like the database would: +20 for the month's first measurement,
// +10 for the day's first weigh-in
function fakeDb() { return { m: [], w: [], xp: 100, months: {}, days: {}, profile: {} }; }
async function fake(ctx, host, db, reqs) {
  await ctx.route(host + "/**", async (route) => {
    const r = route.request(), u = decodeURIComponent(r.url()), m = r.method(), body = r.postData();
    reqs.push(m + " " + u);
    const json = (st, d) => route.fulfill({ status: st, contentType: "application/json", body: JSON.stringify(d) });
    if (u.includes("/auth/v1/token")) return json(200, session);
    if (u.includes("/auth/v1/user")) return json(200, session.user);
    if (u.includes("/rest/v1/rpc/habit_xp_state")) return json(200, { total: db.xp });
    if (u.includes("/rest/v1/rpc/member_me")) return json(200, { member: true, tester: true });   // an invited account (invite-only members beta)
    if (u.includes("/rest/v1/body_measurements")) {
      if (m === "GET") return json(200, db.m.slice().sort((a, b) => (a.measured_on < b.measured_on ? 1 : -1)));
      if (m === "POST") {
        const rows = [].concat(JSON.parse(body)), out = rows.map((x) => {
          const old = db.m.find((y) => y.kind === x.kind && y.measured_on === x.measured_on);
          const rec = Object.assign(old || { id: "m-" + x.kind + "-" + x.measured_on }, x);
          if (!old) { db.m.push(rec); const mo = x.measured_on.slice(0, 7); if (!db.months[mo]) { db.months[mo] = 1; db.xp += 20; } }
          return rec;
        });
        return json(201, out);
      }
      if (m === "DELETE") { const id = (u.match(/id=eq\.([^&]+)/) || [])[1]; db.m = db.m.filter((x) => x.id !== id); return route.fulfill({ status: 204, body: "" }); }
    }
    if (u.includes("/rest/v1/weight_log")) {
      if (m === "GET") return json(200, db.w);
      if (m === "POST") {
        const rows = [].concat(JSON.parse(body)), out = rows.map((x) => {
          const old = db.w.find((y) => y.logged_on === x.logged_on);
          const rec = Object.assign(old || { id: "w-" + x.logged_on, created_at: new Date().toISOString() }, x, { updated_at: new Date().toISOString() });
          if (!old) db.w.push(rec);
          if (!db.days[x.logged_on]) { db.days[x.logged_on] = 1; db.xp += 10; }
          return rec;
        });
        return json(201, out);
      }
    }
    if (u.includes("/rest/v1/profiles")) {
      if (m === "GET") return /vnd\.pgrst\.object/.test(r.headers()["accept"] || "") ? json(200, db.profile) : json(200, [db.profile]);
      Object.assign(db.profile, JSON.parse(body || "{}")); return route.fulfill({ status: 201, body: "" });
    }
    if (u.includes("/rest/v1/health_consents")) return json(200, [{ user_id: UID, version: require("./members-harness").POLICY_VERSION }]);   // consent given (X6)
    if (u.includes("/rest/v1/saved_results")) return m === "GET" ? json(200, []) : route.fulfill({ status: 201, body: "" });
    return route.fulfill({ status: 404, body: "" });
  });
}
async function setup(b, o = {}) {
  const ctx = await b.newContext(o.phone ? devices["iPhone 13"] : { viewport: { width: 1280, height: 900 } });
  const reqs = [], prodDb = fakeDb(), stgDb = fakeDb(), envAsked = [];
  await fake(ctx, PROD, prodDb, reqs);
  await fake(ctx, STG, stgDb, reqs);
  await ctx.route("**/api/habits/env", (r) => { envAsked.push(r.request().url()); if (o.env === 404) return r.fulfill({ status: 404, body: "" }); r.fulfill({ contentType: "application/javascript", body: o.env === false ? ENV_OFF : ENV_ON }); });
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  // the live host and the production alias, served from the local copy, with the accounts switch off (the rollback)
  for (const host of ["https://www.bodymath.io", "https://trainbloom-calculators.vercel.app", PREVIEW]) await ctx.route(host + "/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/habits/env")) return route.fallback();
    if (url.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" });
    // a request still in flight when its test closes the context is dropped quietly; any other error still fails the run
    try {
      const res = await route.fetch({ url: BASE + url.pathname + url.search });
      if (url.pathname === "/assets/js/layout.js" && host !== PREVIEW) await route.fulfill({ response: res, body: (await res.text()).replace(/var ACCOUNTS_LIVE = (true|false);/, "var ACCOUNTS_LIVE = false;") });
      else await route.fulfill({ response: res });
    }
    catch (e) { if (!(e && /TargetClosed/.test(e.name || "")) && !/has been closed|Target closed|context disposed|response has been disposed/i.test(String(e && e.message))) throw e; }
  });
  await ctx.addInitScript(({ s, signed, stale, shell, uid }) => {
    window.__BM_ANALYTICS_TEST = true;
    if (stale && !sessionStorage.getItem("staleSeeded")) { localStorage.setItem("bm.accounts", "1"); sessionStorage.setItem("staleSeeded", "1"); }
    if (signed && !sessionStorage.getItem("seeded")) {
      localStorage.setItem("sb-stagingtestref-auth-token", JSON.stringify(s));
      localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s));
      sessionStorage.setItem("seeded", "1");
    }
    // o.shell: this tab was just on a member screen (members.js's bm.mbShell, for the signed-in account), on every page
    if (shell) sessionStorage.setItem("bm.mbShell", JSON.stringify({ uid, n: 3 }));
    // <html>'s classes and the members tab bar as bm:auth-ready arrives (this capture listener runs before layout.js's,
    // so before any take-back) and in the page's first frame, which can come before or after that
    window.__preAuth = null;
    document.addEventListener("bm:auth-ready", () => { window.__preAuth = { cls: document.documentElement.className, tabs: !!document.querySelector("nav.mb-tabs") }; }, { capture: true, once: true });
    requestAnimationFrame(() => { window.__first = { cls: document.documentElement.className, tabs: !!document.querySelector("nav.mb-tabs"), beforeAuth: window.__preAuth === null }; });
  }, { s: session, signed: o.signedIn !== false, stale: !!o.stale, shell: !!o.shell, uid: UID });
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, reqs, errors, stgDb, prodDb, envAsked };
}
const text = (p, s) => p.textContent(s).then((t) => (t || "").replace(/\s+/g, " ").trim()).catch(() => "");
const toasts = (p) => p.evaluate(() => window.__toasts || []);
const watchToasts = (p) => p.evaluate(() => {
  window.__toasts = [];
  new MutationObserver(() => { document.querySelectorAll(".bm-toast, [role=status]").forEach((t) => { const s = (t.textContent || "").trim(); if (s && window.__toasts[window.__toasts.length - 1] !== s) window.__toasts.push(s); }); })
    .observe(document.body, { subtree: true, childList: true, characterData: true });
});

(async () => {
  const b = await chromium.launch();

  console.log("1. Which database");
  { const { ctx, page, reqs, envAsked, errors } = await setup(b);
    await page.goto(BASE + "/profile/"); await sleep(2500);
    ok(envAsked.length === 1, "test site: asks /api/habits/env once");
    ok(reqs.some((r) => r.includes(STG)) && !reqs.some((r) => r.includes(PROD)), "test site with the staging database: only the staging project is contacted");
    ok(/Progress photos|Photos/.test(await text(page, "#profile")), "test site: the profile shows the Progress photos and Measurements entry (A9a)");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  // A host where accounts end up off: no Supabase at all, and the early member UI is taken back after bm:auth-ready.
  async function offState(page) {
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    return page.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, key: localStorage.getItem("bm.accounts"),
      save: !!document.querySelector(".bm-save"), google: /Continue with Google/.test(document.body.innerText),
      mb: document.documentElement.classList.contains("mb-on") || document.documentElement.classList.contains("mb-pre") }));
  }
  async function homeHidesTracker(page, label) {
    await page.goto(BASE + "/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    const tile = page.locator('a.tile[href="/trending-weight-tracker/"]');
    const hiddenNow = (await tile.count()) === 0 || ((await tile.evaluate((e) => e.hidden)) && !(await tile.isVisible()));
    ok(hiddenNow, label + ": the Trending Weight tile is hidden after bm:auth-ready");
    ok(await page.isVisible('a.soon[data-preview-tile="trending-weight-tracker"]'), label + ": its Coming soon teaser shows from the start, as on the live site");
    let stays = true;
    for (let i = 0; i < 3; i++) {
      await sleep(250);
      if ((await tile.count()) && await tile.isVisible()) stays = false;
    }
    ok(stays, label + ": it stays hidden");
    const cls = await page.evaluate(() => document.documentElement.className);
    ok(!/\bmb-(on|pre)\b/.test(cls), label + ": <html> has neither mb-on nor mb-pre");
    // the Calculators menu is only on pages without the sky (the calculators now have "Back to all tools"): use /workout-tracker/
    await page.goto(BASE + "/workout-tracker/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    await page.click(".nav-toggle").catch(() => {}); await sleep(300);
    ok(!!(await page.$(".nav-menu a")) && !(await page.$('.nav-menu a[href="/trending-weight-tracker/"]')), label + ": the open Calculators menu has no tracker link");
  }
  // The same tab still holding a member shell (layout.js puts the member classes on from the first frame): once
  // bm:auth-ready says accounts are off they are gone. The tracker is the page where only layout.js takes them back.
  async function shellTakenBack(page, label) {
    for (const p of ["/trending-weight-tracker/", "/"]) {
      await page.goto(BASE + p); await sleep(600);
      await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
      await sleep(500);
      const st = await page.evaluate(() => ({ pre: window.__preAuth, first: window.__first, now: document.documentElement.className,
        tabs: !!document.querySelector("nav.mb-tabs"), gear: !!document.querySelector(".mb-gear, .mb-hbtn") }));
      // the shell's member chrome is on until bm:auth-ready takes it back, and in the first frame when that frame comes
      // first (a busy machine can paint first after the take-back: then nothing of it is ever drawn)
      const pre = st.pre || { cls: "none" }, first = st.first || { cls: "none" };
      ok(/\bmb-pre\b/.test(pre.cls) && pre.tabs && (!first.beforeAuth || (/\bmb-pre\b/.test(first.cls) && first.tabs)),
        `${label} ${p}: the member shell put mb-pre and the tab bar on before bm:auth-ready, and in the first frame if it came first (at bm:auth-ready: ${pre.cls || "none"}; first frame: ${first.cls || "none"}${first.beforeAuth ? "" : ", after bm:auth-ready"})`);
      ok(!/\bmb-(on|pre)\b/.test(st.now), `${label} ${p}: after bm:auth-ready <html> has neither mb-on nor mb-pre (${st.now || "none"})`);
      ok(!st.tabs && !st.gear, `${label} ${p}: the members tab bar and the settings button are gone too` + (st.tabs || st.gear ? " (tabs " + st.tabs + ", settings " + st.gear + ")" : ""));
    }
  }
  { const { ctx, page, reqs, errors } = await setup(b, { env: false, shell: true });
    await page.goto(BASE + "/profile/");
    const st = await offState(page);
    ok(st.on === false, "a preview without the staging database: accounts off");
    ok(!reqs.some((r) => r.includes(STG) || r.includes(PROD)), "…zero requests to either project" + (reqs.length ? " (" + reqs[0] + ")" : ""));
    ok(!st.google && !st.save, "…no Continue with Google button and no .bm-save card");
    await shellTakenBack(page, "…a tab with a member shell,");
    await homeHidesTracker(page, "…home");
    ok(!reqs.length, "…still no Supabase request after the home page");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, page, reqs, errors } = await setup(b, { env: 404, shell: true });
    await page.goto(BASE + "/profile/");
    const st = await offState(page);
    ok(st.on === false, "localhost with /api/habits/env answering 404: accounts off");
    ok(!reqs.some((r) => r.includes(PROD)), "…zero requests to the production project");
    ok(!reqs.length, "…zero Supabase requests at all");
    await shellTakenBack(page, "…a tab with a member shell,");
    await homeHidesTracker(page, "…home");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  // P8: a preview host without the staging settings: every member page fails closed, with no way to sign in and not a
  // single request to any *.supabase.co host (counted from the browser's own request log, not only the fakes).
  for (const env of [false, 404]) {
    const { ctx, page, reqs, errors } = await setup(b, { env });
    const sb = []; ctx.on("request", (r) => { if (/^https:\/\/[^/]*\.supabase\.co(\/|$)/.test(r.url())) sb.push(r.url()); });
    const label = "preview host, /api/habits/env " + (env === 404 ? "404" : "without staging") + ": ";
    const SIGNIN = /Continue with Google|Sign in|Sign up|Send (me )?a code|Email me|Log in/i;
    for (const [p, root, want] of [["/profile/", "#profile", /Profiles aren.t available yet/], ["/profile/character/", "#profile", /Profiles aren.t available yet/],
      ["/progress-photos/", "#photos", /Progress photos aren.t available yet/], ["/trending-weight-tracker/", "#tracker", /isn.t available yet|Trending Weight/]]) {
      await page.goto(PREVIEW + p);
      await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
      await sleep(900);
      const st = await page.evaluate((sel) => {
        const r = document.querySelector(sel);
        const controls = Array.from(document.querySelectorAll("button, a, [role=button], input")).filter((e) => e.offsetParent !== null || e.getClientRects().length);
        return { text: r ? r.innerText.replace(/\s+/g, " ").trim() : "", on: window.BMAuth && window.BMAuth.enabled,
          email: !!document.querySelector("input[type=email], input[autocomplete=email]"), labels: controls.map((e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").trim()) };
      }, root);
      const signin = st.email || st.labels.some((t) => SIGNIN.test(t));
      ok(st.on === false && want.test(st.text) && !signin, label + p + " shows the not-available state, no sign-in control" + (want.test(st.text) && !signin ? "" : " (" + st.text.slice(0, 80) + "; " + st.labels.filter((t) => SIGNIN.test(t)).join(", ") + ")"));
    }
    ok(sb.length === 0 && !reqs.length, label + "zero requests to *.supabase.co across the four pages" + (sb.length ? " (" + sb[0] + ")" : ""));
    ok(!errors.length, label + "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // the same with members.js not loading: layout.js alone takes the member classes back
    const { ctx, page, errors } = await setup(b, { env: 404, shell: true });
    await ctx.route("**/assets/js/members.js", (r) => r.abort());
    await page.goto(BASE + "/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    const st = await page.evaluate(() => ({ pre: window.__preAuth, first: window.__first, now: document.documentElement.className, members: !!window.BMMembers }));
    const pre = st.pre || { cls: "none" }, first = st.first || { cls: "none" };
    ok(!st.members && /\bmb-pre\b/.test(pre.cls) && (!first.beforeAuth || /\bmb-pre\b/.test(first.cls)),
      "…members.js blocked, home: the member shell still put mb-pre on before bm:auth-ready, and in the first frame if it came first (at bm:auth-ready: " + (pre.cls || "none") + "; first frame: " + (first.cls || "none") + (first.beforeAuth ? "" : ", after bm:auth-ready") + ")");
    ok(!/\bmb-(on|pre)\b/.test(st.now), "…members.js blocked, home: after bm:auth-ready <html> has neither mb-on nor mb-pre (" + (st.now || "none") + ")");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, page, errors } = await setup(b, { shell: true });   // the staging database: the member shell stays
    await page.goto(BASE + "/trending-weight-tracker/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(1500);
    const cls = await page.evaluate(() => document.documentElement.className);
    ok(/\bmb-on\b/.test(cls) && await page.isVisible("nav.mb-tabs"), "staging, a tab with a member shell: the tracker keeps the member chrome (" + cls + ")");
    await page.goto(BASE + "/workout-tracker/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    await page.click(".nav-toggle").catch(() => {}); await sleep(300);
    ok(!!(await page.$('.nav-menu a[href="/trending-weight-tracker/"]')), "staging, signed in: the Calculators menu keeps the tracker link");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, page, reqs, errors } = await setup(b, { signedIn: false });   // signed out: the public home grid
    await page.goto(BASE + "/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    ok(await page.isVisible('a.tile[href="/trending-weight-tracker/"]'), "staging: the Trending Weight tile stays visible");
    await page.goto(BASE + "/workout-tracker/"); await sleep(600);
    await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    await page.click(".nav-toggle").catch(() => {}); await sleep(300);
    ok(!!(await page.$('.nav-menu a[href="/trending-weight-tracker/"]')), "staging: the Calculators menu keeps the tracker link");
    ok(!reqs.some((r) => r.includes(PROD)), "staging: no request to the production project");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  for (const host of ["https://www.bodymath.io", "https://trainbloom-calculators.vercel.app"]) {
    const { ctx, page, reqs, envAsked, errors } = await setup(b, { stale: true });
    await page.goto(host + "/?accounts=1"); await sleep(800);
    await page.goto(host + "/profile/");
    const st = await offState(page);
    const name = host.replace("https://", "");
    ok(st.on === false, name + " with ?accounts=1 and a stale override: BM_ACCOUNTS_ON is false");
    ok(st.key === null, name + ": the old bm.accounts key is removed");
    ok(!st.save && !st.google, name + ": no Save card and no sign-in UI");
    ok(!reqs.length, name + ": zero Supabase requests" + (reqs.length ? " (" + reqs[0] + ")" : ""));
    ok(!envAsked.length, name + ": never asks for the staging settings");
    ok(!(await page.$(".pf-more2")), name + ": no measurement or photo buttons on the profile");
    await page.goto(host + "/progress-photos/"); await sleep(1500);
    ok(/aren.t available yet/.test(await text(page, "#photos")) && !reqs.length, name + ": progress photos say not available, still no Supabase request");
    // A18: one way back on the not-available pages, the header's "Back to all tools" (no second "See the calculators" link)
    const wayBack = (root) => page.evaluate((r) => ({ links: [...document.querySelectorAll(r + " a")].map((a) => a.textContent.trim()),
      back: [...document.querySelectorAll(".site-header a.alltools")].filter((a) => a.getAttribute("href") === "/" && a.offsetParent && /Back to all tools/.test(a.textContent)).length }), root);
    let wb = await wayBack("#photos");
    ok(!wb.links.length, name + ": progress photos, not available: no on-page 'See the calculators' link" + (wb.links.length ? " (" + wb.links.join(", ") + ")" : ""));
    ok(wb.back === 1, name + ": progress photos, not available: the header's 'Back to all tools' button is there");
    await page.goto(host + "/trending-weight-tracker/"); await sleep(1500);
    ok(/isn.t available yet/.test(await text(page, "#tracker")) && !reqs.length, name + ": the weight tracker says not available, still no Supabase request");
    wb = await wayBack("#tracker");
    ok(!wb.links.length, name + ": weight tracker, not available: no on-page 'See the calculators' link" + (wb.links.length ? " (" + wb.links.join(", ") + ")" : ""));
    ok(wb.back === 1, name + ": weight tracker, not available: the header's 'Back to all tools' button is there");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("2. Measurements (the sheet on the profile)");
  { const { ctx, page, stgDb, errors } = await setup(b, { phone: true });
    await page.goto(BASE + "/body-measurements/"); await sleep(3000);
    ok(/\/profile\/$/.test(page.url()) && await page.isVisible("dialog.ms-sheet[open]"), "the old measurements address opens the sheet on the profile");
    await watchToasts(page);
    await page.fill("#ms-in-waist", "34.5"); await page.click(".ms-save"); await sleep(1200);
    ok(stgDb.m.length === 1 && stgDb.m[0].kind === "waist" && +stgDb.m[0].value === 34.5 && stgDb.m[0].method === "navel", "saves waist 34.5 in, with its method");
    ok((await toasts(page)).some((t) => /\+20 XP · Measurement recorded/.test(t)), "says +20 XP · Measurement recorded");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("3. XP after saving elsewhere (test site)");
  { const { ctx, page, stgDb, errors } = await setup(b);
    await page.goto(BASE + "/profile/"); await sleep(2500);
    await watchToasts(page);
    await page.click('[data-act="log"]'); await sleep(300);
    await page.fill("dialog input[type=text], dialog input[inputmode]", "181.4").catch(() => {});
    await page.locator("dialog button[type=submit]").click().catch(() => {}); await sleep(1500);
    ok(stgDb.w.length === 1 && (await toasts(page)).some((t) => /\+10 XP · Weight logged/.test(t)), "profile: logging today's weight says +10 XP · Weight logged");
    await page.evaluate(() => { window.__toasts = []; const t = document.querySelector(".bm-toast"); if (t) t.textContent = ""; });
    await page.click('[data-act="log"]'); await sleep(300);
    await page.fill("dialog input[type=text], dialog input[inputmode]", "181.0").catch(() => {});
    await page.locator("dialog button[type=submit]").click().catch(() => {}); await sleep(1500);
    ok(!(await toasts(page)).some((t) => /XP/.test(t)), "logging again the same day: no XP message");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
