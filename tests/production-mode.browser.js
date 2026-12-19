// Production mode: the live site with the accounts launch switch on (ACCOUNTS_LIVE = true), as it will be at public
// launch. www.bodymath.io is served from this repo (layout.js rewritten with the switch on) and the production Supabase
// project is answered by the members stand-in (tests/members-harness.js, on tests/lib/postgrest-fake.js). Nothing real
// is ever contacted. Run: BASE=http://localhost:8765 node tests/production-mode.browser.js (or the 'launch' shard).
//
// P2, accounts-only case: a brand-new account on the live host goes through home, a calculator, /profile/ and the
// Trending Weight Tracker. No membership-gate traffic (zero member_me requests: the invite gate is staging-only), no
// Supabase host but the production project, no beta or invite copy anywhere visible, and the account's first save
// succeeds. The health-consent 'I agree' step is added here once X6's consent sheet exists (see CONSENT below).
//
// P7, accounts-only case: with Photos off (A.photos false, server PHOTOS_LIVE unset) an account with a saved result and
// a weigh-in is deleted through POST /api/account/delete with no request to /storage/v1/ or /api/photos/wipe.
"use strict";
const { chromium } = require("playwright");
const { standIn, BASE, R, day } = require("./members-harness");
const WWW = "https://www.bodymath.io";
const PROD_REF = "ibuoklisbfeomrtjedui", PROD = "https://" + PROD_REF + ".supabase.co", KEY = "sb-" + PROD_REF + "-auth-token";
const PAGES = ["/", "/calorie-calculator-tdee/", "/profile/", "/trending-weight-tracker/"];
const GATE_COPY = /beta|invite-only|members only/i;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a brand-new account: no profile row, nothing saved, nothing logged
function fresh(seed) {
  return standIn({ uid: "9a9a9a9a-0000-4000-8000-000000000001", email: "new-person@example.com", seed: seed || (() => ({ profiles: [], saved_results: [], weight_log: [] })) });
}

async function setup(b, seed) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const sb = fresh(seed), hosts = new Set(), rest = [], errors = [];
  let switched = 0;
  await ctx.route(/^https:\/\/[^/]*supabase\.co\//, async (route) => {
    const r = route.request(), u = new URL(r.url());
    hosts.add(u.hostname); rest.push(r.method() + " " + u.hostname + u.pathname);
    if (u.origin !== PROD) return route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"not the production project"}' });
    route.fulfill(await sb.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() }));
  });
  await ctx.route(WWW + "/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" });
    const res = await route.fetch({ url: BASE + url.pathname + url.search });
    if (url.pathname === "/assets/js/layout.js") {
      const src = await res.text(), on = src.replace(/var ACCOUNTS_LIVE = false;/, "var ACCOUNTS_LIVE = true;");
      if (on !== src) switched++;
      return route.fulfill({ response: res, body: on });
    }
    route.fulfill({ response: res });
  });
  await ctx.addInitScript(({ s, key }) => {
    if (location.hostname !== "www.bodymath.io") return;
    window.__BM_ANALYTICS_TEST = true;
    if (!sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); }
  }, { s: sb.session, key: KEY });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, sb, hosts, rest, errors, switched: () => switched };
}
const visible = (p) => p.evaluate(() => document.body ? document.body.innerText : "");

(async () => {
  const b = await chromium.launch();
  console.log("P2. Accounts only, live host, switch on: a new account, no gate, no beta copy");
  const m = await setup(b); const p = m.page;
  try {
    const seen = {};
    for (const path of PAGES) {
      await p.goto(WWW + path); await sleep(path === "/" ? 3500 : 2500);
      seen[path] = await visible(p);
      const hit = (seen[path].match(GATE_COPY) || [])[0];
      ok(!hit, path + ": no beta, invite-only or members-only copy visible" + (hit ? " [found '" + hit + "']" : ""));
    }
    ok(m.switched() >= PAGES.length, "layout.js was served with ACCOUNTS_LIVE = true on every page (" + m.switched() + ")");
    const mode = await p.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, live: window.BM_PUBLIC_HOST, enabled: !!(window.BMAuth && window.BMAuth.enabled), staging: !!(window.BMAuth && window.BMAuth.staging), user: !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()) }));
    ok(mode.on === true && mode.live === true && mode.enabled && !mode.staging && mode.user, "production mode: accounts on, public host, the production project, signed in (" + JSON.stringify(mode) + ")");
    ok(await p.locator(".mb-tabs").count() === 1, "the member tabs show for a brand-new account (no invitation needed)");

    // the account's first save, on a calculator
    await p.goto(WWW + "/calorie-calculator-tdee/"); await sleep(1800);
    await p.fill("#weight", "190"); await p.click("#form button[type=submit]"); await sleep(1500);
    await p.click(".bm-save [data-act=save]"); await sleep(1200);
    // CONSENT: X6's health-consent sheet ('I agree') is not in this build yet (no BMAuth.healthConsent). When it lands,
    // the stand-in starts at consent:false and this step taps 'I agree' before the save goes through.
    const consent = p.locator("dialog.mb-sheet[open] [data-act=agree], dialog.mb-sheet[open] button:has-text('I agree')");
    if (await consent.count()) { await consent.first().click(); await sleep(1500); }
    const saves = m.sb.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/saved_results");
    const card = await p.evaluate(() => { const c = document.querySelector(".bm-save"); return c ? c.innerText.replace(/\s+/g, " ").trim() : ""; });
    ok(m.sb.db.saved_results.length === 1 && saves.length >= 1 && m.sb.db.saved_results[0].user_id === m.sb.uid && /saved/i.test(card) && !/try again|couldn.t|invite/i.test(card),
      "a new account's first save succeeds (" + m.sb.db.saved_results.length + " row, card: '" + card.slice(0, 80) + "')");

    // gate traffic and hosts, over the whole visit
    const memberMe = m.rest.filter((x) => /\/rest\/v1\/rpc\/member_me$/.test(x));
    ok(memberMe.length === 0, "zero requests to /rest/v1/rpc/member_me" + (memberMe.length ? " (" + memberMe.length + ")" : ""));
    const other = [...m.hosts].filter((h) => h !== PROD_REF + ".supabase.co");
    ok(m.hosts.has(PROD_REF + ".supabase.co") && !other.length, "only the production Supabase host was contacted (" + [...m.hosts].join(", ") + ")");
    ok(!m.rest.some((x) => /\/rpc\/(member_access_status|member_invite|member_revoke)$/.test(x)), "no other staging-gate RPC was called");
    ok(!m.errors.length, "no page errors" + (m.errors.length ? ": " + m.errors.join("; ").slice(0, 300) : ""));
  } catch (e) { ok(false, "error: " + (e && e.message || e)); }
  await m.ctx.close();

  // P7, accounts-only case: Photos is off in production (A.photos false, server PHOTOS_LIVE unset), so deleting an
  // account with a saved result and a weigh-in (L13's shape) goes through the one endpoint and never touches Storage
  console.log("P7. Accounts only, live host: deleting an account never touches Storage while Photos is off");
  const d = await setup(b, () => ({ profiles: [{ user_id: "U", display_name: "Sam", character: { id: "tiny", options: {} } }],
    saved_results: [Object.assign(R.tdee(5), { id: "r-1", user_id: "U" })], weight_log: [{ id: "w1", user_id: "U", logged_on: day(1), weight: 180, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() }] }));
  const dp = d.page;
  try {
    const server = [], pageReqs = [];
    dp.on("request", (r) => pageReqs.push(r.method() + " " + r.url()));
    // the real api/account/delete.mjs, answering the production project through the stand-in, Photos off on the server
    const api = await require("./lib/account-api.js").route(d.ctx, { plan: [], log: [],
      project: (q) => { server.push(q.method + " " + new URL(q.url).pathname); return d.sb.handle(q); },
      env: { SUPABASE_URL: PROD, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_prod_review", SUPABASE_SECRET_KEY: "sb_secret_test_prod_review" } });
    await dp.goto(WWW + "/profile/?view=settings"); await sleep(2600);
    ok((await dp.evaluate(() => !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()) && window.BMAuth.photos === false)), "production: signed in, A.photos is false");
    await dp.click("[data-act=delete]");
    await dp.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(500);
    const body = ((await dp.textContent("dialog.mb-sheet[open] .pf-zap .mb-body").catch(() => "")) || "").trim();
    const built = await dp.evaluate(() => BMMembers.deleteWarning(BMAuth).then((h) => { const x = document.createElement("div"); x.innerHTML = h; return x.textContent; }));
    ok(body === built + " Download your data first." && !/progress photos|body measurements/.test(body), "the delete sheet is deleteWarning(A), without photos or measurements (" + body.slice(0, 160) + ")");
    await dp.fill("dialog.mb-sheet[open] #pf-confirm", "DELETE");
    await dp.click("dialog.mb-sheet[open] [data-act=acct-yes]");
    await dp.waitForURL(WWW + "/", { timeout: 8000 }).catch(() => {}); await sleep(1200);
    ok(new URL(dp.url()).pathname === "/" && api.log.length === 1 && api.log[0].path === "/api/account/delete" && api.log[0].status === 200, "one POST /api/account/delete, 200, then the home page (" + api.log.map((x) => x.path + " " + x.status).join(", ") + ")");
    ok(d.sb.deleted.has(d.sb.uid) && !["profiles", "saved_results", "weight_log"].some((t) => (d.sb.db[t] || []).some((r) => r.user_id === d.sb.uid)), "the account, its saved result and its weigh-in are gone");
    ok(/Your account and all your data were deleted\./.test(await dp.textContent(".bm-toast").catch(() => "")), "the home page says 'Your account and all your data were deleted.'");
    const storage = pageReqs.concat(server).filter((x) => /\/storage\/v1\//.test(x)), wipe = pageReqs.filter((x) => /\/api\/photos\/wipe/.test(x));
    ok(!storage.length && !wipe.length, "no request to /storage/v1/ (page or server) and none to /api/photos/wipe (" + storage.concat(wipe).join(", ") + ")");
    ok(server.some((x) => /rpc\/delete_my_account$/.test(x)) && server.some((x) => /^DELETE \/auth\/v1\/admin\/users\//.test(x)), "the server ran delete_my_account and the admin delete (" + server.join(", ") + ")");
    ok(!d.errors.length, "deletion: no page errors" + (d.errors.length ? ": " + d.errors.join("; ").slice(0, 300) : ""));
  } catch (e) { ok(false, "error: " + (e && e.message || e)); }
  await d.ctx.close();
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
