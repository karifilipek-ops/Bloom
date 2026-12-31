// Production mode: the live site with the accounts launch switch on (ACCOUNTS_LIVE = true), as it will be at public
// launch. www.bodymath.io is served from this repo (layout.js rewritten with the switch on) and the production Supabase
// project is answered by the members stand-in (tests/members-harness.js, on tests/lib/postgrest-fake.js). Nothing real
// is ever contacted. Run: BASE=http://localhost:8765 node tests/production-mode.browser.js (or the 'launch' shard).
//
// P2, accounts-only case: a brand-new account on the live host goes through home, a calculator, /profile/ and the
// Trending Weight Tracker. No membership-gate traffic (zero member_me requests: the invite gate is staging-only), no
// Supabase host but the production project, no beta or invite copy anywhere visible, and the account's first save
// succeeds, after the health-consent sheet's 'I agree' (the stand-in starts without consent).
//
// P7, accounts-only case: with Photos off (A.photos false, server PHOTOS_LIVE unset) an account with a saved result and
// a weigh-in is deleted through POST /api/account/delete with no request to /storage/v1/ or /api/photos/wipe.
//
// P10, accounts-only launch (Photos off, Habits 'off'): Google (the ?code= return) and the email code both sign in; the
// first TDEE save (after 'I agree'), /profile/ shows it, Download my data, sign out, delete account. Only
// the production project, no member_me, no /storage/v1, no links to the unlaunched pages, no beta or test copy. Plus:
// with the switch off, ?accounts=1 on www does nothing and removes bm.accounts.
//
// X5b walk (C23), after P2 and P7: the same live site walked end to end with the members stand-in in live mode
// (tests/members-harness.js member({ live: true }), max-rows 1000). /api/habits/env, /api/account/delete and
// /api/health run the REAL api/ modules with the production environment (HABITS_MODE=live, SUPABASE_URL = the
// production project, PHOTOS_LIVE unset). Cases: X5b-1 signed out (calculators, zero Supabase traffic); X5b-2 one member from sign-in to
// export (Google through the production project, the queued save, profile, 1,200 weigh-ins at max-rows 1,000, Habits
// off then everyone, export; deletion is P7's case above); X5b-3 the member pages signed out and /api/health; X5b-4
// the launch copy left in the client source. Steps another part has not shipped yet print a line starting with
// PENDING (part id, what, where): never a pass; the summary lists them by name. The launch-dependent assertions sit
// behind the constants below: each asserts the CURRENT state precisely now, and the opposite once flipped.
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { standIn, member, BASE, R, day } = require("./members-harness");
const T = require("../assets/js/trend.js");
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

// o (P10, optional): sb (stand-in options), signedIn (false: start signed out), accountsLive (false: layout.js with the switch off, the rollback)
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
      const src = await res.text(), want = o.accountsLive === false ? "false" : "true", on = src.replace(/var ACCOUNTS_LIVE = (true|false);/, "var ACCOUNTS_LIVE = " + want + ";");
      if (/var ACCOUNTS_LIVE = true;/.test(on)) switched++;
      return route.fulfill({ response: res, body: on });
    }
    route.fulfill({ response: res });
  });
  await ctx.addInitScript(require("./lib/choices.js").choices);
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

// ===== X5b walk: constants and helpers =====
// ---- one-line switches, flipped by the PR that ships each change ----
// X5 Phase 7 (the launch PR): the members-beta / invite-only / test copy is gone from the client.
const LAUNCH_COPY_FLIPPED = true;
// X5 Phase 7 (the launch PR): the tracker landing is indexable and listed in sitemap.xml.
const LAUNCH_INDEX_FLIPPED = true;
// P1: the sign-in component (email code, Terms + Privacy links, the age line from BMLegal.MIN_AGE).
const P1_SIGNIN_SHIPPED = true;
// X6: the health-consent sheet (BMAuth.healthConsent). Read from auth.js's public API so the walk follows the branch:
// shipped, the stand-in starts without consent and the walk taps 'I agree'; not shipped, it is PENDING (not a pass).
const X6_CONSENT_SHIPPED = /\bhealthConsent: healthConsent\b/.test(fs.readFileSync(path.join(__dirname, "../assets/js/auth.js"), "utf8"));

const ROOT = path.join(__dirname, "..");
const LIVE = WWW;
const PROD_SB = PROD;
const STAGING_REF = "ybhxqpeylfomfprdbkud";
const PUB = "sb_publishable_vQnkT9sdxx17pyusUjBbCw_k59_JtcD";   // the production publishable key (auth.js)
const PROD_ENV = { HABITS_MODE: "live", SUPABASE_URL: PROD_SB, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: "sb_secret_test_prod_walk", PHOTOS_LIVE: "" };
const COPY_RX = /\bbeta\b|invite-only|invite only|bodymath test/i;
const MEMBER_PAGES = ["/profile/", "/profile/character/", "/trending-weight-tracker/", "/habits/", "/progress-photos/", "/body-measurements/"];
const PRIVATE_NOINDEX = ["/profile/", "/profile/character/", "/habits/", "/progress-photos/", "/body-measurements/"];
const INDEXABLE_AFTER_LAUNCH = ["/trending-weight-tracker/"];
const SHEET = "dialog[data-health-sheet][open]";

const pending = [];
const pend = (id, owner, what) => { pending.push(id + " (" + owner + ")"); console.log("  PENDING " + id + " [" + owner + "]: " + what); };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// ---- the real api/ modules, run here with the production environment ----
let envMod = null, healthMods = null;
async function runWithEnv(env, fn) {
  const names = Object.keys(PROD_ENV).concat(["OPS_HEALTH_SECRET", "HABITS_ALLOWED_HOSTS", "HABITS_SUPABASE_URL", "HABITS_SUPABASE_PUBLISHABLE_KEY", "HABITS_SUPABASE_SECRET_KEY", "HABITS_VAPID_PUBLIC_KEY", "HABITS_VAPID_PRIVATE_KEY", "HABITS_VAPID_SUBJECT"]);
  const keep = {}; names.forEach((k) => { keep[k] = process.env[k]; delete process.env[k]; });
  Object.assign(process.env, env);
  try { return await fn(); } finally { names.forEach((k) => { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }); }
}

// The live site with a production member: the members stand-in in live mode, plus the production endpoints.
//   o: members-harness options (seed, consent, signedIn, mode, ...)
// Returns the harness object plus: reqs (every http(s) URL the browser asked for), envAnswers (the bodies
// /api/habits/env returned), api (the account endpoint's log), apiUpstream (URLs the delete module called).
async function prod(b, o) {
  const m = await member(b, Object.assign({ live: true, reduced: true, maxRows: 1000 }, o));
  m.reqs = []; m.envAnswers = []; m.apiUpstream = [];
  m.ctx.on("request", (r) => { const u = r.url(); if (/^https?:/.test(u)) m.reqs.push(r.method() + " " + u); });
  // /api/habits/env: the real module, HABITS_MODE=live, the production project (registered last, so it wins)
  await m.ctx.route(LIVE + "/api/habits/env", async (route) => {
    envMod = envMod || await import(path.join(ROOT, "api/habits/env.mjs"));
    const req = route.request();
    const res = await runWithEnv(PROD_ENV, () => envMod.GET(new Request(req.url(), { headers: req.headers() })));
    const body = await res.text();
    m.envAnswers.push({ status: res.status, body });
    return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") || "application/javascript", body });
  });
  // /api/health: the real api/health.mjs with the production environment. As in tests/ops/api.test.mjs, its project
  // calls go through api/_lib/ops.mjs's deps.fetch, here answered as the production database (ops_health with
  // m.opsReasons, empty = healthy), and Habits' optional module is stubbed out (deps.loadHabitsHealth -> null)
  m.opsReasons = []; m.healthUpstream = [];
  await m.ctx.route(LIVE + "/api/health**", async (route) => {
    healthMods = healthMods || { health: await import(path.join(ROOT, "api/health.mjs")), ops: await import(path.join(ROOT, "api/_lib/ops.mjs")) };
    const { health, ops } = healthMods;
    const req = route.request();
    const res = await runWithEnv(PROD_ENV, async () => {
      const fetch0 = ops.deps.fetch, load0 = health.deps.loadHabitsHealth;
      ops.deps.fetch = async (url, init = {}) => {
        const hd = {}; Object.entries(init.headers || {}).forEach(([k, v]) => { hd[k.toLowerCase()] = v; });
        m.healthUpstream.push({ method: init.method || "GET", url: String(url), apikey: hd.apikey || "" });
        if (String(url) === PROD_SB + "/rest/v1/rpc/ops_health" && hd.apikey === PROD_ENV.SUPABASE_SECRET_KEY)
          return new Response(JSON.stringify({ environment: "production", reasons: m.opsReasons, open_alerts: [] }), { status: 200, headers: { "content-type": "application/json" } });
        return new Response('{"message":"not found"}', { status: 404, headers: { "content-type": "application/json" } });
      };
      health.deps.loadHabitsHealth = async () => null;
      try { return await health.GET(new Request(req.url(), { headers: req.headers() })); }
      finally { ops.deps.fetch = fetch0; health.deps.loadHabitsHealth = load0; }
    });
    const headers = {}; res.headers.forEach((v, k) => { headers[k] = v; });
    return route.fulfill({ status: res.status, headers, body: await res.text() });
  });
  // /api/account/delete (D25-A): the real module with the production environment, against the stand-in
  m.api = await require("./lib/account-api.js").route(m.ctx, { plan: [], log: [], env: PROD_ENV,
    project: (req) => { m.apiUpstream.push(req.method + " " + req.url); return m.sb.handle(req); } });
  // Google sign-in through the production project: authorize sends the browser straight back with a code
  await m.ctx.route(PROD_SB + "/auth/v1/authorize**", (r) => {
    const u = new URL(r.request().url());
    m.reqs.push("AUTHORIZE " + u.searchParams.get("provider"));
    r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } });
  });
  // the email-code path (P1): the code is checked by /auth/v1/verify, which answers with the session
  await m.ctx.route(PROD_SB + "/auth/v1/verify**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m.sb.session) }));
  return m;
}

// the hosts and projects the browser contacted
function hostCheck(m, label) {
  const hosts = [...new Set(m.reqs.filter((x) => !/^AUTHORIZE /.test(x)).map((x) => new URL(x.split(" ")[1]).hostname))].sort();
  const sbHosts = hosts.filter((h) => /supabase\.co$/.test(h));
  ok(sbHosts.every((h) => h === PROD_REF + ".supabase.co"), label + ": the only Supabase project contacted is production (" + (sbHosts.join(", ") || "none") + ")");
  ok(!m.reqs.some((x) => x.includes(STAGING_REF)) && !m.reqs.some((x) => /bmreview|bmstaging/.test(x)), label + ": the staging project is never contacted");
  ok(hosts.every((h) => h === "www.bodymath.io" || h === PROD_REF + ".supabase.co"), label + ": no other host is contacted (" + hosts.join(", ") + ")");
  ok(m.envAnswers.every((a) => !/supabaseUrl|supabaseKey|membersRule/.test(a.body) && /"live":true/.test(a.body)),
    label + ": /api/habits/env answered " + m.envAnswers.length + " time(s), always the live answer with no project URL or key");
  ok(!m.log.some((x) => x.path === "/rest/v1/rpc/member_me"), label + ": zero member_me requests (C6)");
  ok(!m.errors.length, label + ": no page errors" + (m.errors.length ? " (" + m.errors.slice(0, 3).join(" | ") + ")" : ""));
}

// copy on screen: the members-beta / invite-only / test wording
async function screenCopy(p) {
  return p.evaluate((src) => { const rx = new RegExp(src, "i"); const t = (document.title || "") + "\n" + (document.body ? document.body.innerText : ""); return t.split("\n").filter((l) => rx.test(l)); }, COPY_RX.source);
}
// copy in the client source: string literals with words in them (class names and comments don't count), and the
// visible text of the member pages' HTML (comments and scripts stripped). Returns ["file:line: text"].
function sourceCopy() {
  const out = [];
  const js = ["assets/js", "assets/js/habits"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".js")).map((f) => d + "/" + f));
  for (const f of js) read(f).split("\n").forEach((l, i) => {
    const re = /(["'])((?:\\.|(?!\1).)*)\1/g; let mm;
    while ((mm = re.exec(l))) if (/\s/.test(mm[2]) && COPY_RX.test(mm[2])) out.push(f + ":" + (i + 1) + ": " + mm[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90));
  });
  for (const pg of MEMBER_PAGES.concat(["/habits/manifest.webmanifest"])) {
    const f = pg.endsWith("/") ? pg.slice(1) + "index.html" : pg.slice(1);
    const lines = read(f).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " ")).replace(/<script[\s\S]*?<\/script>/g, (c) => c.replace(/[^\n]/g, " ")).split("\n");
    lines.forEach((l, i) => { const t = l.replace(/<[^>]*>/g, " "); if (COPY_RX.test(t)) out.push(f + ":" + (i + 1) + ": " + t.replace(/\s+/g, " ").trim().slice(0, 90)); });
  }
  return out;
}
// the copy the launch PR removes (X5 Phase 7), as it reads today: [file, text it contains]
const PREFLIP_COPY = [
  ["assets/js/auth.js", "Saving is part of the members beta, which is invite-only for now."],
  ["assets/js/members.js", "Members beta"],
  ["assets/js/members.js", "Your profile, weight tracker, measurements and progress photos are invite-only"],
];


(async () => {
  const b = await chromium.launch();
  console.log("P2. Accounts only, live host, switch on: a new account, no gate, no beta copy");
  const m = await setup(b, null, { sb: { consent: false } }); const p = m.page;   // a brand-new account: no health consent yet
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
    // the health-consent sheet (X6): the first save asks; 'I agree' stores the consent, then the save goes through
    const asked = await p.waitForSelector("dialog.mb-sheet[open] [data-hc=agree]", { timeout: 8000 }).then(() => true, () => false);
    ok(asked, "the first save asks for health consent (the sheet's 'I agree', [data-hc=agree])");
    if (asked) { await p.click("dialog.mb-sheet[open] [data-hc=agree]"); await sleep(1500); }
    const qlen = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.saveQueue") || "[]").length);
    ok(m.sb.db.health_consents.length === 1 && m.sb.db.saved_results.length === 1 && qlen === 0,
      "'I agree': exactly one health_consents row, one saved_results row and an empty bm.saveQueue (" + m.sb.db.health_consents.length + ", " + m.sb.db.saved_results.length + ", " + qlen + ")");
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
  // The account starts without health consent: the first save asks ('I agree') before it goes through.
  console.log("P10. Accounts only (Photos and Habits off): Google and email-code sign-in, first save, export, sign out, delete");
  const q = await setup(b, null, { signedIn: false, sb: { mode: "off", consent: false } }); const qp = q.page;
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
    const asked = await qp.waitForSelector("dialog.mb-sheet[open] [data-hc=agree]", { timeout: 8000 }).then(() => true, () => false);
    ok(asked, "the first save asks for health consent (the sheet's 'I agree', [data-hc=agree])");
    if (asked) { await qp.click("dialog.mb-sheet[open] [data-hc=agree]"); await sleep(1500); }
    const qlen = await qp.evaluate(() => JSON.parse(localStorage.getItem("bm.saveQueue") || "[]").length);
    ok(q.sb.db.health_consents.length === 1 && q.sb.db.saved_results.length === 1 && q.sb.db.saved_results[0].calculator === "tdee" && qlen === 0,
      "'I agree': exactly one health_consents row, the first TDEE save stored (one saved_results row) and an empty bm.saveQueue (" + q.sb.db.health_consents.length + ", " + q.sb.db.saved_results.length + ", " + qlen + ")");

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

    // 6. sign in again, with an email code, from the footer's sign-in sheet on home
    await qp.click(".bm-acct-btn"); await qp.waitForSelector("dialog.bm-signsheet[open] .bm-signin", { timeout: 8000 });
    await qp.click('dialog.bm-signsheet[open] [data-si="open"]'); await qp.fill("dialog.bm-signsheet[open] input[type=email]", "new-person@example.com");
    await qp.click('dialog.bm-signsheet[open] [data-si="send"]'); await qp.waitForSelector("dialog.bm-signsheet[open] input[autocomplete=one-time-code]", { timeout: 8000 });
    await qp.fill("dialog.bm-signsheet[open] input[autocomplete=one-time-code]", "123456"); await sleep(2500);   // 6 digits verify by themselves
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

  // P10 with the switch OFF (the rollback): ?accounts=1 on www turns nothing on and clears an old bm.accounts override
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

  try {
    // ------------------------------------------------------------------------------------------------------------
    console.log("X5b-1. Signed out on the live site: the calculators work and nothing talks to Supabase");
    {
      const m = await prod(b, { signedIn: false, seed: () => ({ profiles: [], saved_results: [], weight_log: [] }) }); const p = m.page;
      await p.goto(LIVE + "/"); await sleep(1500);
      const home = await p.evaluate(() => ({ on: window.BM_ACCOUNTS_ON, live: !!(window.BMAuth && window.BMAuth.enabled), staging: window.BMAuth && window.BMAuth.staging, photos: window.BMAuth && window.BMAuth.photos, host: location.hostname }));
      ok(home.host === "www.bodymath.io" && home.on === true && home.live === true && home.staging === false, "www.bodymath.io with ACCOUNTS_LIVE on: accounts on, production client (not staging)");
      for (const [pg, fill] of [["/calorie-calculator-tdee/", "193"], ["/protein-calculator-1/", "180"]]) {
        await p.goto(LIVE + pg); await sleep(1300);
        await p.fill("#weight", fill); await p.click("#form button[type=submit]"); await sleep(1200);
        const shown = await p.evaluate(() => { const r = document.querySelector("#results"); return !!r && !r.hidden && /\d/.test(r.textContent); });
        ok(shown, pg + ": the result shows signed out");
      }
      ok(!m.reqs.some((x) => /supabase\.co/.test(x)), "signed out: zero Supabase requests on the home page and two calculators (" + (m.reqs.filter((x) => /supabase/.test(x))[0] || "none") + ")");
      ok(!m.envAnswers.length, "the calculators and home page never ask /api/habits/env on the live site");
      const robots = await p.evaluate(() => (document.querySelector('meta[name="robots"]') || {}).content || "");
      ok(!/noindex/i.test(robots), "a calculator page has no noindex meta");
      hostCheck(m, "signed out");
      await m.ctx.close();
    }

    // ------------------------------------------------------------------------------------------------------------
    console.log("X5b-2. One member, start to finish: sign in, save, profile, weight, Habits, export (deletion: P7 above)");
    {
      const n = 1200, longLog = () => { const w = []; for (let k = n - 1; k >= 0; k--) w.push({ id: "w" + k, user_id: "U", logged_on: day(k), weight: +(180 + 50 * k / n + Math.sin(k) * 0.8).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() }); return w; };
      const seed = () => ({ profiles: [{ user_id: "U", display_name: "Alex", character: { id: "tiny", options: {} }, weight_goal: null, weight_goal_unit: "lb", goal_mode: null, goal_start: null, milestone_step: null, preferred_unit: "lb", seen_stats: [], notes_notice_seen: true }],
        saved_results: [], weight_log: longLog() });
      // production starts with Habits off (habit_config.mode 'off'); consent: no health_consents row yet
      const m = await prod(b, { signedIn: false, consent: !X6_CONSENT_SHIPPED, mode: "off", seed }); const p = m.page;
      const uid = m.sb.uid;

      // a) the sign-in sheet, from Save on a calculator
      await p.goto(LIVE + "/calorie-calculator-tdee/"); await sleep(1500);
      await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1300);
      ok(!m.reqs.some((x) => /supabase\.co/.test(x)), "a result on screen, still signed out: zero Supabase requests");
      await p.click(".bm-save [data-act=save]"); await sleep(1100);
      const sheet = await p.evaluate(() => {
        const d = document.querySelector("dialog.mb-sheet[open]"); if (!d) return null;
        const links = [...d.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") + "|" + a.textContent.trim());
        return { links, text: d.innerText.replace(/\s+/g, " "), google: !!d.querySelector(".bm-google"), email: !!d.querySelector("input[type=email]"), alt: !!d.querySelector("[data-si=open]"), emailCode: typeof (window.BMAuth || {}).emailCode === "function" };
      });
      ok(!!sheet && sheet.google, "Save signed out: the sign-in sheet opens with Continue with Google");
      const AGE_LINE = "By continuing you agree to the Terms and Privacy Policy.";   // the age moved to the health-data sheet (2026-12-23)
      if (P1_SIGNIN_SHIPPED) {
        ok(sheet && sheet.links.some((l) => /^\/terms\/\|/.test(l)) && sheet.links.some((l) => /^\/privacy\/\|/.test(l)), "the sign-in sheet links Terms and Privacy (" + (sheet && sheet.links.join(", ")) + ")");
        ok(sheet && sheet.text.replace(/\u2019/g, "'").includes(AGE_LINE), "the sign-in sheet has the consent line (no age: it is confirmed on the health-data sheet): '" + AGE_LINE + "'");
        await p.click("dialog.mb-sheet[open] [data-si=open]").catch(() => {}); await sleep(400);
        const emailField = await p.locator("dialog.mb-sheet[open] input[type=email]").count();
        ok(sheet && sheet.emailCode && sheet.alt && emailField === 1, "the sign-in sheet offers the email code (BMAuth.emailCode; 'Continue with email' opens an email field)");
      } else {
        // today's sheet, exactly: Privacy only, no Terms link, no age line, no email code
        ok(sheet && JSON.stringify(sheet.links) === JSON.stringify(["/privacy/|Privacy"]) && !sheet.text.includes(min + " or older") && !sheet.email && !sheet.emailCode,
          "pre-P1 sign-in sheet as it is today: one link (Privacy), no Terms link, no age line, no email code (" + (sheet && sheet.links.join(", ")) + ")");
        pend("P1-legal-line", "P1", "sign-in sheets (save sheet 'dialog.mb-sheet[open]', the footer's sign-in sheet 'dialog.bm-signsheet[open]', P.signInPanel) need the Terms link (a[href='/terms/']), the Privacy link and '" + AGE_LINE + "'; set P1_SIGNIN_SHIPPED = true when BMAuth.mountSignIn lands");
        pend("P1-email-code", "P1", "email-code sign-in (BMAuth.emailCode / verifyCode, POST /auth/v1/otp then /auth/v1/verify on " + PROD_REF + ") is not in assets/js/auth.js yet");
      }

      // b) Google sign-in (fake authorize -> back with a code -> the production project's token answer)
      await p.click("dialog.mb-sheet[open] .bm-google"); await sleep(3500);
      const signed = await p.evaluate((k) => ({ token: !!localStorage.getItem(k), host: location.hostname, user: !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()) }), "sb-" + PROD_REF + "-auth-token");
      ok(m.reqs.includes("AUTHORIZE google") && signed.token && signed.user && signed.host === "www.bodymath.io", "Continue with Google: through the production project's authorize, back on www.bodymath.io signed in");
      ok(m.log.some((x) => x.path === "/auth/v1/token"), "the code was exchanged at the production project's /auth/v1/token");

      // c) the queued result asks for health consent once (X6), then saves
      if (X6_CONSENT_SHIPPED) {
        ok(await p.locator(SHEET).count() === 1 && !m.db.saved_results.length, "back from sign-in: the health sheet asks before the queued result is uploaded");
        await p.click(SHEET + " [data-hc=agree]"); await sleep(1800);
        ok(m.db.health_consents.length === 1 && m.db.health_consents[0].user_id === uid, "I agree: one health_consents row for the account");
      } else {
        await sleep(1800);
        ok(await p.locator(SHEET).count() === 0, "no health sheet without X6 (BMAuth.healthConsent is not in auth.js)");
        pend("X6-consent-walk", "X6", "the health-consent sheet (BMAuth.healthConsent, " + SHEET + " [data-hc=agree]) before the queued save and the first habit; the stand-in starts with consent on until auth.js exports healthConsent");
      }
      ok(m.db.saved_results.length === 1 && m.db.saved_results[0].calculator === "tdee" && m.db.saved_results[0].user_id === uid, "the saved result is in the production project (tdee)");

      // d) profile
      await p.goto(LIVE + "/profile/"); await sleep(2600);
      const prof = await p.evaluate(() => ({ text: document.body.innerText, tabs: [...document.querySelectorAll(".mb-tab span")].map((x) => x.textContent).join(",") }));
      ok(/Alex/.test(prof.text) && /Profile/.test(prof.tabs) && /Weight/.test(prof.tabs), "profile: the member's name and the member tabs (" + prof.tabs + ")");
      ok(!/Habits/.test(prof.tabs), "Habits mode off on production: no Habits tab");

      // e) weight: 1,200 weigh-ins at max-rows 1,000 show the newest
      const r = T.compute(m.db.weight_log.map((w) => ({ date: w.logged_on, kg: w.weight * T.KG_PER_LB })), { today: day(0) });
      const want = Math.round(r.trend / T.KG_PER_LB * 10) / 10;
      const num = (s) => parseFloat(String(s).replace(/[^0-9.]/g, ""));
      await p.goto(LIVE + "/trending-weight-tracker/"); await sleep(2800);
      const gets = m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/weight_log");
      ok(gets.length >= 2 && gets.every((x) => /limit=1000/.test(x.q)), "weight: " + n + " weigh-ins read in " + gets.length + " pages of at most 1,000");
      ok(/logged today/.test(await p.textContent(".mb-loggedtop").catch(() => "")), "weight: the Weight tab says logged today (the newest row)");
      const trk = num(await p.textContent(".mb-wtcard .wt-st b").catch(() => ""));
      ok(trk === want, "weight: the trend is over all " + n + " rows (" + want + " lb), saw " + trk);
      await p.goto(LIVE + "/trending-weight-tracker/?view=logbook"); await sleep(2300);
      ok((await p.getAttribute(".mb-book [data-act=edit][data-date]", "data-date").catch(() => null)) === day(0), "weight: the logbook's first row is today");

      // f) measurements and photos: behind layout.js's PHOTOS_LIVE switch (F1)
      const hasPhotosSwitch = /var PHOTOS_LIVE\s*=/.test(read("assets/js/layout.js"));
      const photos = await p.evaluate(() => window.BMAuth && window.BMAuth.photos);
      if (!hasPhotosSwitch) {
        ok(photos === false, "photos and measurements are off on the live site today (BMAuth.photos false)");
        pend("F1-photos-switch", "F1", "assets/js/layout.js has no PHOTOS_LIVE switch yet (C30); measurements and the photo upload walk on the live site start once it does");
      } else {
        ok(typeof photos === "boolean", "BMAuth.photos is a boolean (" + photos + ")");
      }
      pend("X5-measurements-walk", "F1 / X5", "add a measurement on /body-measurements/ against " + PROD_REF + " once the live site turns measurements on (PHOTOS_LIVE)");
      pend("X5-photo-upload-walk", "F1 / F8", "upload a progress photo (Storage on " + PROD_REF + ") and check delete removes it, once PHOTOS_LIVE and server PHOTOS_LIVE=1 are set");

      // g) Habits: production starts 'off', then the rollout opens it (the kill switch is mode 'off')
      await p.goto(LIVE + "/habits/"); await p.waitForSelector("#habits .hb-gate, .hb-daypanel", { timeout: 15000 }).catch(() => {}); await sleep(900);
      ok(/Habits isn.t available right now\./.test(await p.textContent("#habits").catch(() => "")) && !(await p.$(".hb-daypanel")), "Habits, mode off (production's first setting): 'Habits isn’t available right now.'");
      const titleOff = await p.title();
      ok(titleOff === "Habits | Bodymath.io", "the Habits title is 'Habits | Bodymath.io' (" + titleOff + ")");
      m.sb.setMode("everyone");
      await p.goto(LIVE + "/habits/"); await p.waitForSelector(".mb-addbtn", { timeout: 15000 }).catch(() => {}); await sleep(900);
      ok(!!(await p.$(".mb-addbtn")) && !(await p.$("#habits .hb-gate")), "Habits, mode everyone: the member's Habits screen (Add a habit, no gate)");
      ok(m.log.some((x) => x.path === "/rest/v1/rpc/habit_me" && x.apikey === PUB), "Habits asks habit_me on the production project with the production key");
      await p.click(".mb-addbtn"); await sleep(600);
      await p.locator(".mb-tpl", { hasText: "screen time" }).click(); await sleep(400);
      await p.click(".mb-hbform button[type=submit]");
      await p.waitForSelector(".hb-row:has-text('screen time')", { timeout: 8000 }).catch(() => {}); await sleep(900);
      const made = m.db.habits.find((h) => /screen time/.test(h.name) && h.user_id === uid);
      ok(!!made && made.start_date === new Date().toISOString().slice(0, 10), "Habits: create (consent already given: no second sheet, " + (await p.locator(SHEET).count()) + " open)");
      const rowL = p.locator(".hb-row", { hasText: "screen time" }).first();
      const tap = async (loc) => { await loc.evaluate((e) => e.scrollIntoView({ block: "center" })); const bx = await loc.boundingBox(); await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); };
      await tap(rowL.locator(".hb-check")); await sleep(1200);
      const e1 = () => m.db.habit_entries.find((e) => made && e.habit_id === made.id);
      ok(e1() && e1().value === 1 && await rowL.locator(".hb-check").getAttribute("aria-pressed") === "true", "Habits: tick saved done and shown done");
      await tap(p.locator(".mb-hbundo button")); await sleep(1200);
      ok(e1() && e1().value === 0 && await rowL.locator(".hb-check").getAttribute("aria-pressed") === "false", "Habits: Undo, back to not done");
      if (X6_CONSENT_SHIPPED) ok(m.db.health_consents.length === 1, "consent was asked once for the whole walk (" + m.db.health_consents.length + " row)");
      pend("H5-device-404", "H5", "D10-A: POST /api/habits/device must answer 404 with push off on production (api/habits/device.mjs has no push-off 404 yet)");

      // h) export
      await p.goto(LIVE + "/profile/?view=privacy"); await sleep(2500);
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), p.click("[data-act=export]")]);
      const file = dl ? JSON.parse(fs.readFileSync(await dl.path(), "utf8")) : {};
      ok((file.weight_log || []).length === n && (file.saved_results || []).length === 1 && (file.habits || []).some((h) => made && h.id === made.id),
        "Download my data: all " + n + " weigh-ins, the saved result and the habit (" + (file.weight_log || []).length + ", " + (file.saved_results || []).length + ", " + (file.habits || []).length + ")");
      ok(!JSON.stringify(file).includes("access_token") && !JSON.stringify(file).includes("sb_secret"), "the export has no tokens or keys");

      // i) copy and indexing on the member pages, as the live site renders them
      const hits = [], robots = {};
      for (const pg of MEMBER_PAGES) {
        await p.goto(LIVE + pg); await sleep(1800);
        (await screenCopy(p)).forEach((l) => hits.push(pg + ": " + l.trim().slice(0, 80)));
        robots[pg] = await p.evaluate(() => (document.querySelector('meta[name="robots"]') || {}).content || "");
      }
      ok(!hits.length, "signed in on the member pages: no 'beta', 'invite-only' or 'Bodymath Test' on screen (" + (hits.join(" | ") || "none") + ")");
      ok(PRIVATE_NOINDEX.every((pg) => /noindex/i.test(robots[pg])), "private member pages stay noindex (" + PRIVATE_NOINDEX.map((pg) => pg + "=" + (robots[pg] || "-")).join(", ") + ")");
      const sitemap = read("sitemap.xml");
      for (const pg of INDEXABLE_AFTER_LAUNCH) {
        const listed = sitemap.includes("https://www.bodymath.io" + pg) || sitemap.includes("https://bodymath.io" + pg);
        if (LAUNCH_INDEX_FLIPPED) ok(!/noindex/i.test(robots[pg]) && listed, pg + ": indexable after launch (no noindex meta) and in sitemap.xml");
        else {
          ok(/noindex/i.test(robots[pg]) && !listed, pg + ": pre-launch state exactly: noindex meta and not in sitemap.xml");
          const line = read(pg.slice(1) + "index.html").split("\n").findIndex((l) => /name="robots"/.test(l)) + 1;
          pend("X5-P7-index-" + pg.replace(/\//g, ""), "X5 Phase 7", pg.slice(1) + "index.html:" + line + " drop the noindex meta and add " + pg + " to sitemap.xml; then LAUNCH_INDEX_FLIPPED = true");
        }
      }

      hostCheck(m, "the member walk");
      ok(m.envAnswers.length >= 2, "/api/habits/env was asked by the Habits page (" + m.envAnswers.length + " times)");
      await m.ctx.close();
    }

    // ------------------------------------------------------------------------------------------------------------
    console.log("X5b-3. Signed out on the member pages: the copy and the health endpoint");
    {
      const m = await prod(b, { signedIn: false, mode: "off", seed: () => ({ profiles: [], saved_results: [], weight_log: [] }) }); const p = m.page;
      const hits = [];
      for (const pg of MEMBER_PAGES) { await p.goto(LIVE + pg); await sleep(1500); (await screenCopy(p)).forEach((l) => hits.push(pg + ": " + l.trim().slice(0, 80))); }
      ok(!hits.length, "signed out on the member pages: no 'beta', 'invite-only' or 'Bodymath Test' on screen (" + (hits.join(" | ") || "none") + ")");
      // /api/health is the REAL api/health.mjs (production environment), its ops_health call answered as a healthy
      // production database; then the database reports a reason and the same endpoint turns 503
      const getHealth = () => p.evaluate(() => fetch("/api/health").then((r) => r.json().then((j) => ({ s: r.status, cc: r.headers.get("cache-control"), j }))).catch((e) => ({ s: 0, e: String(e) })));
      const h = await getHealth();
      ok(h.s === 200 && h.j && h.j.ok === true && Object.keys(h.j).join() === "ok" && h.cc === "public, max-age=30", "/api/health on the live site: 200 {ok:true} and nothing else without the bearer, cache-control public, max-age=30 (" + JSON.stringify(h) + ")");
      const up = (m.healthUpstream || []).filter((x) => x.url === PROD_SB + "/rest/v1/rpc/ops_health");
      ok(up.length === 1 && up[0].method === "POST" && up[0].apikey === PROD_ENV.SUPABASE_SECRET_KEY && (m.healthUpstream || []).every((x) => x.url.startsWith(PROD_SB + "/")),
        "the endpoint asked the production project's ops_health with the secret key, nothing else (" + (m.healthUpstream || []).map((x) => x.method + " " + x.url).join(", ") + ")");
      m.opsReasons = ["environment_unmarked"];
      const bad = await getHealth();
      ok(bad.s === 503 && bad.j && bad.j.ok === false && Object.keys(bad.j).join() === "ok", "the database reports environment_unmarked: /api/health answers 503 {ok:false}, still nothing else without the bearer (" + JSON.stringify(bad) + ")");
      m.opsReasons = [];
      hostCheck(m, "signed out, member pages");
      await m.ctx.close();
    }

    // ------------------------------------------------------------------------------------------------------------
    console.log("X5b-4. The launch copy in the client (X5 Phase 7 removes it)");
    {
      const found = sourceCopy();
      if (LAUNCH_COPY_FLIPPED) ok(!found.length, "no 'beta', 'invite-only' or 'Bodymath Test' copy left in the client (" + (found.join(" | ") || "none") + ")");
      else {
        const matched = PREFLIP_COPY.map(([f, t]) => found.find((x) => x.startsWith(f + ":") && x.includes(t)));
        ok(matched.every(Boolean) && found.length === PREFLIP_COPY.length,
          "pre-launch copy is exactly the " + PREFLIP_COPY.length + " known strings (found " + found.length + ": " + found.join(" | ") + ")");
        found.forEach((x) => pend("X5-P7-copy " + x.split(": ")[0], "X5 Phase 7", x + "  (remove in the launch PR; then LAUNCH_COPY_FLIPPED = true)"));
      }
    }
  } catch (e) { ok(false, "X5b walk error: " + (e && e.stack || e)); }
  await b.close();
  console.log("\npending (not passes): " + pending.length + (pending.length ? "\n  - " + pending.join("\n  - ") : ""));
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
