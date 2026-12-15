// Browser tests: the TEST SITE on the staging database, and the body measurements page.
//   python3 -m http.server 8765 (in the repo), then node tests/staging-site.browser.js
// Both Supabase projects are replaced by fakes; nothing real is contacted. /api/habits/env is answered by the test.
const { chromium, devices } = require("playwright");
const BASE = "http://localhost:8765";
const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
const STG = "https://stagingtestref.supabase.co";
const UID = "11111111-2222-3333-4444-555555555555";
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
    if (u.includes("/rest/v1/saved_results")) return m === "GET" ? json(200, []) : route.fulfill({ status: 201, body: "" });
    return route.fulfill({ status: 404, body: "" });
  });
}
async function setup(b, o = {}) {
  const ctx = await b.newContext(o.phone ? devices["iPhone 13"] : { viewport: { width: 1280, height: 900 } });
  const reqs = [], prodDb = fakeDb(), stgDb = fakeDb(), envAsked = [];
  await fake(ctx, PROD, prodDb, reqs);
  await fake(ctx, STG, stgDb, reqs);
  await ctx.route("**/api/habits/env", (r) => { envAsked.push(r.request().url()); r.fulfill({ contentType: "application/javascript", body: o.env === false ? ENV_OFF : ENV_ON }); });
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  // the live host, served from the local copy
  await ctx.route("https://www.bodymath.io/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/habits/env")) return route.fallback();
    if (url.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" });
    route.fulfill({ response: await route.fetch({ url: BASE + url.pathname + url.search }) });
  });
  await ctx.addInitScript(({ s, signed }) => {
    window.__BM_ANALYTICS_TEST = true;
    if (signed && !sessionStorage.getItem("seeded")) {
      localStorage.setItem("sb-stagingtestref-auth-token", JSON.stringify(s));
      localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s));
      sessionStorage.setItem("seeded", "1");
    }
  }, { s: session, signed: o.signedIn !== false });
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
    ok(!/Log measurements|Progress photos/.test(await text(page, "#profile")), "members beta: measurements and photos kept out of the profile (deferred)");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, page, reqs, errors } = await setup(b, { env: false });
    await page.goto(BASE + "/profile/"); await sleep(2500);
    ok(!reqs.some((r) => r.includes(STG)) && reqs.some((r) => r.includes(PROD)), "a preview without the staging database: works as before (main project)");
    ok(!/Log measurements/.test(await text(page, "#profile")), "…and no measurement or photo buttons");
    ok(!errors.length, "no page errors");
    await ctx.close(); }
  { const { ctx, page, reqs, envAsked, errors } = await setup(b);
    await page.goto("https://www.bodymath.io/?accounts=1"); await sleep(800);
    await page.goto("https://www.bodymath.io/profile/"); await sleep(2500);
    ok(!envAsked.length && !reqs.some((r) => r.includes(STG)), "live site: never asks for the staging settings, never contacts staging");
    ok(!(await page.$(".pf-more2")), "live site: no measurement or photo buttons on the profile");
    await page.goto("https://www.bodymath.io/progress-photos/"); await sleep(1500);
    ok(/aren.t available yet/.test(await text(page, "#photos")), "live site: progress photos say not available");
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
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
