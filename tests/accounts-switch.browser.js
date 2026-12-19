// Browser test: the accounts launch switch (assets/js/layout.js) and the auth fallback (assets/js/auth.js).
//   npm ci, python3 -m http.server 8765 (in the repo), then node tests/accounts-switch.browser.js
// The public hosts and a preview host are served from the local copy. Every Supabase request is recorded,
// and answered by a fake, so nothing real is ever contacted.
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765";
const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
const HOSTS = {
  www: "https://www.bodymath.io",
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

async function setup(b) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const sb = [], errors = [];
  // Left in the browser by an older version of the site: an old setting, and a production sign-in. A page that
  // turned accounts on would use that session and contact production, so "zero Supabase requests" can fail.
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("bm.accounts", "1"); localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } } catch (e) {} }, SESSION);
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
      route.fulfill({ response: await route.fetch({ url: BASE + url.pathname + url.search }) });
    });
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, sb, errors };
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
  const { ctx, page, sb, errors } = await setup(b);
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
  await ctx.close();
}

(async () => {
  const b = await chromium.launch();
  try {
    await offCase(b, "the live site, with the old test switch in the address and an old setting left in the browser", HOSTS.www + "/?accounts=1", HOSTS.www + "/protein-calculator-1/?accounts=1");
    await offCase(b, "the production alias, with the old test switch in the address", HOSTS.alias + "/?accounts=1", HOSTS.alias + "/profile/");
    await offCase(b, "a preview link", HOSTS.preview + "/?accounts=1", HOSTS.preview + "/protein-calculator-1/");

    console.log("local development (localhost)");
    const { ctx, page, sb, errors } = await setup(b);
    await page.goto(BASE + "/", { waitUntil: "load" });
    const s = await state(page);
    ok(s.on === true, "BM_ACCOUNTS_ON is true on localhost");
    ok(s.enabled === true, "BMAuth is enabled on localhost");
    ok(s.key === null, "the old setting is cleared here too");
    ok(sb.every((r) => r.includes(PROD)), "only the (faked) project is contacted");
    ok(errors.length === 0, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
    await ctx.close();
  } finally {
    await b.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
