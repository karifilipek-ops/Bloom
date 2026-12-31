// Browser test: the accounts launch switch (assets/js/layout.js) and the auth fallback (assets/js/auth.js).
//   npm ci, python3 -m http.server 8765 (in the repo), then node tests/accounts-switch.browser.js
// The public hosts and a preview host are served from the local copy. Every Supabase request is recorded,
// and answered by a fake, so nothing real is ever contacted.
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765";
const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
const HOSTS = {
  www: "https://www.bodymath.io",
  apex: "https://bodymath.io",
  alias: "https://trainbloom-calculators.vercel.app",
  preview: "https://trainbloom-calculators-git-x-bloom-f5b2.vercel.app",
};
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A signed-in session for the production project, stored the way supabase-js stores it.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000), UID = "11111111-2222-3333-4444-555555555555";
const SESSION = { access_token: b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig",
  refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
  user: { id: UID, aud: "authenticated", role: "authenticated", email: "member@example.com", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };

// The public hosts get layout.js with the switch forced on or off (`live`), so both the launched site and the rollback
// are covered whatever the repo ships; live undefined serves layout.js as shipped.
async function setup(b, live, guest) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const sb = [], errors = [];
  // Left in the browser by an older version of the site: an old setting, and a production sign-in. A page that
  // turned accounts on would use that session and contact production, so "zero Supabase requests" can fail.
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("bm.accounts", "1"); if (s) localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } } catch (e) {} }, guest ? null : SESSION);
  await ctx.route(/^https:\/\/[^/]*supabase\.co\//, (route) => {
    const r = route.request();
    sb.push(r.method() + " " + r.url());
    const u = r.url();
    if (u.includes("/auth/v1/user")) return route.fulfill({ status: 401, contentType: "application/json", body: '{"msg":"no session"}' });
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  for (const h of Object.values(HOSTS)) {
    await ctx.route(h + "/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" });
      const res = await route.fetch({ url: BASE + url.pathname + url.search });
      if (live !== undefined && url.pathname === "/assets/js/layout.js" && h !== HOSTS.preview) return route.fulfill({ response: res, body: (await res.text()).replace(/var ACCOUNTS_LIVE = (true|false);/, "var ACCOUNTS_LIVE = " + live + ";") });
      route.fulfill({ response: res });
    });
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  // which sign-in script each page asked for: the full auth.js, or the accounts-off stand-in auth-off.js (layout.js)
  const authJs = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (/^\/assets\/js\/auth(-off)?\.js$/.test(u.pathname)) authJs.push(u.host + u.pathname); });
  return { ctx, page, sb, errors, authJs };
}

async function state(page) {
  await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
  await sleep(800);
  return page.evaluate(() => ({
    on: window.BM_ACCOUNTS_ON,
    enabled: !!(window.BMAuth && window.BMAuth.enabled),
    key: localStorage.getItem("bm.accounts"),
    acct: !!document.querySelector(".bm-acct"),
    save: !!document.querySelector(".bm-save"),
    google: /Continue with Google/.test(document.body.innerText),
  }));
}

async function offCase(b, label, start, second) {
  console.log(label);
  const { ctx, page, sb, errors, authJs } = await setup(b, false);
  await page.goto(start, { waitUntil: "load" });
  let s = await state(page);
  ok(s.on === false, "BM_ACCOUNTS_ON is false");
  ok(s.enabled === false, "BMAuth is not enabled");
  ok(s.key === null, "the old setting is cleared");
  ok(!s.acct && !s.save && !s.google, "no account button, no Save card, no 'Continue with Google'");
  if (second) {
    await page.goto(second, { waitUntil: "load" });
    s = await state(page);
    ok(s.on === false && s.key === null && !s.acct && !s.google, "still off on " + new URL(second).pathname);
  }
  ok(sb.length === 0, "zero Supabase requests" + (sb.length ? " (" + sb.slice(0, 3).join(", ") + ")" : ""));
  ok(errors.length === 0, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
  // The public hosts (accounts switch off) get the small auth-off.js in place of auth.js on every page; any other host
  // gets the full auth.js, which decides there (here: no staging database, so accounts off).
  const host = new URL(start).host, pages = second ? 2 : 1, full = authJs.filter((x) => x.endsWith("/auth.js")), off = authJs.filter((x) => x.endsWith("/auth-off.js"));
  if (host === new URL(HOSTS.preview).host) ok(full.length === pages && !off.length, "a preview link: every page loads the full auth.js, never auth-off.js (" + authJs.join(", ") + ")");
  else ok(!full.length && off.length === pages && off.every((x) => x.startsWith(host + "/")), host + ": no page requests /assets/js/auth.js; each loads auth-off.js instead (" + authJs.join(", ") + ")");
  await ctx.close();
}

(async () => {
  const b = await chromium.launch();
  try {
    await offCase(b, "switch off (the rollback): the live site, with the old test switch in the address and an old setting left in the browser", HOSTS.www + "/?accounts=1", HOSTS.www + "/protein-calculator-1/?accounts=1");
    await offCase(b, "switch off: the production alias, with the old test switch in the address", HOSTS.alias + "/?accounts=1", HOSTS.alias + "/profile/");
    await offCase(b, "switch off: the live site without www", HOSTS.apex + "/", HOSTS.apex + "/calorie-calculator-tdee/");
    await offCase(b, "a preview link", HOSTS.preview + "/?accounts=1", HOSTS.preview + "/protein-calculator-1/");

    const shipped = /var ACCOUNTS_LIVE = true;/.test(require("fs").readFileSync(require("path").join(__dirname, "../assets/js/layout.js"), "utf8"));
    console.log("the live site exactly as the repo ships it (switch " + (shipped ? "on" : "off") + ")");
    {
      const { ctx, page, authJs } = await setup(b, undefined, true);   // a new visitor, signed out
      await page.goto(HOSTS.www + "/", { waitUntil: "load" });
      const s = await state(page);
      const see = (q) => page.locator(q).isVisible().catch(() => false);
      const tile = await see('a.tile[href="/trending-weight-tracker/"]'), soon = await see('a.soon[data-preview-tile="trending-weight-tracker"]');
      ok(s.on === shipped && s.enabled === shipped && authJs.length === 1 && authJs[0].endsWith(shipped ? "/auth.js" : "/auth-off.js"), "accounts are " + (shipped ? "on" : "off") + " (" + authJs.join(", ") + ")");
      ok(tile === shipped && soon === !shipped, "home shows " + (shipped ? "the real Trending Weight Tracker, not its teaser" : "the tracker's teaser, not the tool"));
      ok(await see('a.soon[data-preview-tile="habit-tracker"]') && await see('a.tile[href="/supplement-research-index/"]'), "the Habit Tracker is still Coming soon, and the Supplement Research Index is a real tool");
      await ctx.close();
    }

    // On the members branch the local copy is a test host: it uses the staging database that /api/habits/env names,
    // and with no staging settings accounts are off (it never falls back to production).
    async function homeTracker(page) {
      await page.goto(BASE + "/", { waitUntil: "load" });
      await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
      await sleep(500);
      const tile = await page.locator('a.tile[href="/trending-weight-tracker/"]').isVisible().catch(() => false);
      const teaser = await page.locator('a.soon[data-preview-tile="trending-weight-tracker"]').isVisible().catch(() => false);
      // the Calculators menu is only on pages without the sky (the calculators now have "Back to all tools"): use /workout-tracker/
      await page.goto(BASE + "/workout-tracker/", { waitUntil: "load" });
      await page.waitForFunction(() => window.BMAuth !== undefined, null, { timeout: 10000 }).catch(() => {});
      await sleep(500);
      await page.click(".nav-toggle").catch(() => {}); await sleep(300);
      const menu = !!(await page.$('.nav-menu a[href="/trending-weight-tracker/"]'));
      return { tile, menu, teaser };
    }
    console.log("localhost with the staging settings (members branch)");
    {
      const { ctx, page, sb, errors, authJs } = await setup(b);
      await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript",
        body: 'window.BM_HABITS_ENV={enabled:true,supabaseUrl:"https://bmstaging.supabase.co",supabaseKey:"k"};' }));
      await page.goto(BASE + "/", { waitUntil: "load" });
      const s = await state(page);
      ok(s.on === true && s.enabled === true, "accounts are on (staging database)");
      ok(authJs.length === 1 && /\/assets\/js\/auth\.js$/.test(authJs[0]), "the full auth.js is loaded, not auth-off.js (" + authJs.join(", ") + ")");
      ok(s.key === null, "the old setting is cleared here too");
      const t = await homeTracker(page);
      ok(t.tile && t.menu, "the Trending Weight tile and its menu link are visible");
      ok(!t.teaser, "its Coming soon teaser is not (the real tool is there)");
      ok(!sb.some((r) => r.includes(PROD)), "zero requests to the production project");
      ok(errors.length === 0, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
      await ctx.close();
    }
    console.log("localhost with /api/habits/env answering 404 (members branch)");
    {
      const { ctx, page, sb, errors } = await setup(b);
      await ctx.route("**/api/habits/env", (r) => r.fulfill({ status: 404, body: "" }));
      await page.goto(BASE + "/", { waitUntil: "load" });
      const s = await state(page);
      ok(s.on === false && s.enabled === false, "accounts are off");
      ok(!s.acct && !s.save && !s.google, "no account button, no Save card, no 'Continue with Google'");
      const t = await homeTracker(page);
      ok(!t.tile && !t.menu, "no Trending Weight tile and no menu link after bm:auth-ready");
      ok(t.teaser, "the tracker's Coming soon teaser shows instead, from the start, as on the live site");
      ok(sb.length === 0, "zero Supabase requests" + (sb.length ? " (" + sb[0] + ")" : ""));
      ok(errors.length === 0, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
      await ctx.close();
    }
    // The staging settings must never point a test host at the production project (auth.js refuses that URL as
    // staging). The browser holds a production sign-in (setup), so using that project would show up as requests.
    console.log("a test host whose /api/habits/env names the production project (members branch)");
    {
      const { ctx, page, sb, errors } = await setup(b);
      await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript",
        body: 'window.BM_HABITS_ENV={enabled:true,supabaseUrl:"' + PROD + '",supabaseKey:"k"};' }));
      await page.goto(BASE + "/", { waitUntil: "load" });
      let s = await state(page);
      ok(s.on === false && s.enabled === false, "accounts are off");
      ok(!s.acct && !s.save && !s.google, "no account button, no Save card, no 'Continue with Google'");
      for (const [where, url] of [["localhost", BASE + "/profile/"], ["a preview link", HOSTS.preview + "/profile/"]]) {
        await page.goto(url, { waitUntil: "load" });
        s = await state(page);
        ok(s.on === false && s.enabled === false && !s.acct && !s.save && !s.google, "still off on /profile/ (" + where + ")");
      }
      ok(sb.length === 0, "zero Supabase requests" + (sb.length ? " (" + sb.slice(0, 3).join(", ") + ")" : ""));
      ok(errors.length === 0, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
      await ctx.close();
    }
  } finally {
    await b.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
