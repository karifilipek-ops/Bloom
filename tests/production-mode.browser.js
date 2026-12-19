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
//
// P10, accounts-only launch (Photos off, Habits 'off'): Google (the ?code= return) and the email code both sign in; the
// first TDEE save (the consent step pending X6), /profile/ shows it, Download my data, sign out, delete account. Only
// the production project, no member_me, no /storage/v1, no links to the unlaunched pages, no beta or test copy. Plus:
// with the switch off, ?accounts=1 on www does nothing and removes bm.accounts.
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
// (o: extra stand-in options, such as P10's mode 'off' for Habits)
function fresh(seed, o) {
  return standIn(Object.assign({ uid: "9a9a9a9a-0000-4000-8000-000000000001", email: "new-person@example.com", seed: seed || (() => ({ profiles: [], saved_results: [], weight_log: [] })) }, o || {}));
}

// o (P10, optional): sb (stand-in options), signedIn (false: start signed out), accountsLive (false: layout.js as shipped)
async function setup(b, seed, o) {
  o = o || {};
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, acceptDownloads: true });
  const sb = fresh(seed, o.sb), hosts = new Set(), rest = [], errors = [];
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
      const src = await res.text(), on = o.accountsLive === false ? src : src.replace(/var ACCOUNTS_LIVE = false;/, "var ACCOUNTS_LIVE = true;");
      if (on !== src) switched++;
      return route.fulfill({ response: res, body: on });
    }
    route.fulfill({ response: res });
  });
  await ctx.addInitScript(({ s, key, signedIn }) => {
    if (location.hostname !== "www.bodymath.io") return;
    window.__BM_ANALYTICS_TEST = true;
    if (signedIn && !sessionStorage.getItem("__seeded")) { localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem("__seeded", "1"); }
  }, { s: sb.session, key: KEY, signedIn: o.signedIn !== false });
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

  // P10, accounts-only launch: ACCOUNTS_LIVE true, Photos off (no PHOTOS_LIVE switch, server PHOTOS_LIVE unset), Habits
  // off in the database (mode 'off'). One person's whole first visit on www: Google sign-in (the ?code= return), the
  // first TDEE save, the profile, Download my data, sign out, sign in again with an email code, delete the account.
  // CONSENT: X6's health-consent sheet (BMAuth.healthConsent) is not in this build yet; pending X6, the save goes
  // through without it (the same step as P2's CONSENT note taps 'I agree' once the sheet exists).
  console.log("P10. Accounts only (Photos and Habits off): Google and email-code sign-in, first save, export, sign out, delete");
  const q = await setup(b, null, { signedIn: false, sb: { mode: "off" } }); const qp = q.page;
  try {
    const reqs = [], links = [], chrome = [], verify = [], otp = [];
    qp.on("request", (r) => reqs.push(r.method() + " " + r.url()));
    const CHROME_COPY = /beta|invite-only|Bodymath Test/i;
    const look = async (label) => {
      const l = await qp.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => new URL(a.getAttribute("href"), location.href))
        .filter((u) => /^\/(habits|progress-photos|body-measurements)(\/|$)/.test(u.pathname)).map((u) => u.pathname));
      l.forEach((x) => links.push(label + " -> " + x));
      const t = await qp.evaluate(() => [...document.querySelectorAll("header, nav, .mb-tabs, .bm-acct, .mb-hero, .mb-shell, footer")].map((e) => e.innerText).join(" "));
      const hit = (t.match(CHROME_COPY) || [])[0]; if (hit) chrome.push(label + ": '" + hit + "'");
    };
    const token = () => qp.evaluate((k) => !!localStorage.getItem(k), KEY);
    const signedIn = () => qp.evaluate(() => !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()));
    // Google: the provider sends the browser straight back with a one-time code (the PKCE return the live site gets)
    await q.ctx.route(PROD + "/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=abc" } }); });
    // the email code: otp accepted, verify answers with the account's session
    await q.ctx.route(PROD + "/auth/v1/otp**", (r) => { otp.push(r.request().postData() || ""); r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
    await q.ctx.route(PROD + "/auth/v1/verify**", (r) => { verify.push(r.request().postData() || ""); r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(q.sb.session) }); });

    // 1. Google, from /profile/ signed out
    await qp.goto(WWW + "/profile/"); await qp.waitForSelector(".pf-signin [data-si=google]", { timeout: 15000 }); await sleep(500);
    await look("/profile/ signed out");
    await qp.click(".pf-signin [data-si=google]");
    await qp.waitForURL(/\/profile\//, { timeout: 10000 }).catch(() => {}); await sleep(3000);
    const exch = q.rest.filter((x) => /^POST [^ ]+\/auth\/v1\/token$/.test(x));
    ok(await signedIn() && await token() && exch.length >= 1 && !/[?&]code=/.test(qp.url()), "Google: the ?code= return signs in on /profile/ (token exchange " + exch.length + ", url " + qp.url().replace(WWW, "") + ")");
    await look("/profile/ signed in");

    // 2. the first save, on the TDEE calculator
    await qp.goto(WWW + "/calorie-calculator-tdee/"); await qp.waitForSelector("#weight", { timeout: 15000 }); await sleep(1200);
    await look("/calorie-calculator-tdee/");
    await qp.fill("#weight", "190"); await qp.click("#form button[type=submit]");
    await qp.waitForSelector(".bm-save [data-act=save]", { timeout: 10000 }); await qp.click(".bm-save [data-act=save]"); await sleep(1500);
    const consent = qp.locator("dialog.mb-sheet[open] [data-act=agree], dialog.mb-sheet[open] button:has-text('I agree')");
    const hasConsent = await qp.evaluate(() => typeof (window.BMAuth && window.BMAuth.healthConsent) === "function");
    if (hasConsent && await consent.count()) { await consent.first().click(); await sleep(1500); }
    ok(q.sb.db.saved_results.length === 1 && q.sb.db.saved_results[0].calculator === "tdee", "the first TDEE save is stored (" + q.sb.db.saved_results.length + " row" + (hasConsent ? ", after the consent step" : "; consent step pending X6") + ")");

    // 3. /profile/ shows it
    await qp.goto(WWW + "/profile/?view=results"); await sleep(2600);
    await look("/profile/?view=results");
    ok(await qp.locator(".mb-row[data-res]").count() === 1 && /TDEE|calorie/i.test(await qp.textContent(".mb-row[data-res]").catch(() => "")), "/profile/ History shows the saved TDEE result");

    // 4. Settings > Privacy & support: Download my data
    await qp.goto(WWW + "/profile/?view=settings"); await sleep(2600);
    await look("/profile/?view=settings");
    await qp.goto(WWW + "/profile/?view=privacy"); await sleep(2600);
    await look("/profile/?view=privacy");
    const [dl] = await Promise.all([qp.waitForEvent("download", { timeout: 15000 }).catch(() => null), qp.click("[data-act=export]")]);
    const json = dl ? await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()) : "";
    let data = null; try { data = JSON.parse(json); } catch (e) {}
    ok(!!dl && !!data && Array.isArray(data.saved_results) && data.saved_results.length === 1 && !("habits" in data), "Download my data downloads a JSON file with the saved result and no Habits data (" + (dl ? dl.suggestedFilename() : "no download") + ")");

    // 5. sign out from Settings: the token leaves, home says so
    await qp.goto(WWW + "/profile/?view=settings"); await sleep(2600);
    await qp.click(".mb-btn[data-act=out]"); await qp.waitForURL(WWW + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
    const toast1 = await qp.evaluate(() => { const t = document.querySelector(".bm-toast"); return t && t.classList.contains("on") ? t.textContent : ""; });
    ok(new URL(qp.url()).pathname === "/" && !(await token()) && !(await signedIn()) && toast1 === "Signed out on this device.", "sign out: on / with no token and '" + toast1 + "'");
    await look("/ signed out");

    // 6. sign in again, with an email code, from the account menu on home
    await qp.click(".bm-acct-btn"); await qp.waitForSelector(".bm-acct-menu:not([hidden]) .bm-signin", { timeout: 8000 });
    await qp.click('.bm-acct-menu [data-si="open"]'); await qp.fill(".bm-acct-menu input[type=email]", "new-person@example.com");
    await qp.click('.bm-acct-menu [data-si="send"]'); await qp.waitForSelector(".bm-acct-menu input[autocomplete=one-time-code]", { timeout: 8000 });
    await qp.fill(".bm-acct-menu input[autocomplete=one-time-code]", "123456"); await qp.click('.bm-acct-menu [data-si="verify"]'); await sleep(2500);
    ok(await signedIn() && await token() && otp.length === 1 && /new-person@example\.com/.test(otp[0]) && verify.length === 1 && /"token":"123456"/.test(verify[0]), "email code: one code sent, one verify, signed in again (" + otp.length + "/" + verify.length + ")");

    // 7. delete the account from Settings: home with the message
    const api = await require("./lib/account-api.js").route(q.ctx, { plan: [], log: [], project: q.sb.handle,
      env: { SUPABASE_URL: PROD, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_prod_review", SUPABASE_SECRET_KEY: "sb_secret_test_prod_review" } });
    await qp.goto(WWW + "/profile/?view=settings"); await sleep(2600);
    await qp.click("[data-act=delete]"); await qp.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(500);
    await qp.fill("dialog.mb-sheet[open] #pf-confirm", "DELETE"); await qp.click("dialog.mb-sheet[open] [data-act=acct-yes]");
    await qp.waitForURL(WWW + "/", { timeout: 8000 }).catch(() => {}); await sleep(1200);
    ok(new URL(qp.url()).pathname === "/" && api.log.length === 1 && api.log[0].status === 200 && /Your account and all your data were deleted\./.test(await qp.textContent(".bm-toast").catch(() => "")) && !(await token()),
      "delete account: one POST /api/account/delete (200), then / with 'Your account and all your data were deleted.'");

    // over the whole visit
    ok(!q.rest.some((x) => /\/rest\/v1\/rpc\/member_me$/.test(x)), "zero requests to /rest/v1/rpc/member_me");
    const other = [...q.hosts].filter((h) => h !== PROD_REF + ".supabase.co");
    ok(q.hosts.has(PROD_REF + ".supabase.co") && !other.length && !reqs.some((x) => /\/api\/habits\/env/.test(x)), "only the production Supabase project was contacted, and no staging settings were asked for (" + [...q.hosts].join(", ") + ")");
    ok(!reqs.some((x) => /\/storage\/v1\//.test(x)), "no /storage/v1 request");
    ok(!links.length, "no link to /habits/, /progress-photos/ or /body-measurements/" + (links.length ? " (" + links.join("; ") + ")" : ""));
    ok(!chrome.length, "no beta, invite-only or 'Bodymath Test' text in the member chrome" + (chrome.length ? " (" + chrome.join("; ") + ")" : ""));
    ok(!q.errors.length, "accounts-only: no page errors" + (q.errors.length ? ": " + q.errors.join("; ").slice(0, 300) : ""));
  } catch (e) { ok(false, "error: " + (e && e.message || e)); }
  await q.ctx.close();

  // P10 with the switch OFF (as shipped): ?accounts=1 on www turns nothing on and clears an old bm.accounts override
  console.log("P10. Switch off on www: ?accounts=1 has no effect and removes bm.accounts");
  const z = await setup(b, null, { accountsLive: false });
  try {
    await z.ctx.addInitScript(() => { if (location.hostname === "www.bodymath.io" && !sessionStorage.getItem("__acc")) { localStorage.setItem("bm.accounts", "1"); sessionStorage.setItem("__acc", "1"); } });
    for (const path of ["/?accounts=1", "/calorie-calculator-tdee/?accounts=1"]) {
      await z.page.goto(WWW + path); await sleep(2500);
      const st = await z.page.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, enabled: !!(window.BMAuth && window.BMAuth.enabled), stored: localStorage.getItem("bm.accounts"), acct: !!document.querySelector(".bm-acct"), save: !!document.querySelector(".bm-save [data-act=save]") }));
      ok(st.on === false && !st.enabled && st.stored === null && !st.acct, path + ": accounts stay off, no account menu, bm.accounts removed " + JSON.stringify(st));
    }
    ok(z.switched() === 0 && !z.hosts.size, "no Supabase host was contacted (" + [...z.hosts].join(", ") + ")");
    ok(!z.errors.length, "switch off: no page errors" + (z.errors.length ? ": " + z.errors.join("; ").slice(0, 300) : ""));
  } catch (e) { ok(false, "error: " + (e && e.message || e)); }
  await z.ctx.close();
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
