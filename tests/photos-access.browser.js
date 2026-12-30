// Finding the photos page and who gets in (F1): the members-beta invite screen and its 'Try again' (no inline
// handler), a member revoked mid-session, the photos page's own in-place retry next to the invite retry, the member
// chrome from the first frame, the launch switch on emulated live hosts, and signed-out in-app browsers.
// The fake Supabase project is tests/fake-supabase.js through tests/photos-harness.js; the live-host checks map
// bodymath.io and trainbloom-calculators.vercel.app to the local server with Chromium's --host-resolver-rules.
//   BASE=http://localhost:8765 node tests/photos-access.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const H = require("./photos-harness.js");
const { F, BASE, UID, D30, D60, sleep, text } = H;
const t = H.counter(), ok = t.ok;

const PORT = +(new URL(BASE).port || 80);
const PROD = "https://ibuoklisbfeomrtjedui.supabase.co";            // auth.js's production project
const SEED = { path: "/progress-photos/", sessions: [[D60, "s0"], [D30, "s1"]], photos: [["s0", "front", "fig0.jpg"], ["s1", "front", "exif.jpg"], ["s1", "side", "fig1.jpg"]] };
const until = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn().catch(() => false)) return true; await sleep(step); } return false; };
const photosShown = (p) => p.evaluate(() => { const im = document.querySelector("#photos .pp-img[src]"); return !!(im && im.complete && im.naturalWidth > 0); });
const NO_CONN = /Check your connection/i;
const rls403 = () => ({ count: 1, status: 403, body: { code: "42501", message: "permission denied for table progress_photos", details: null, hint: null } });   // fresh each time: the fake counts down in the object

// no main-frame navigation for ms after fn() (the in-place retry), and the requests it made
async function noNavigation(p, ms, fn) {
  let navs = 0; const onNav = (f) => { if (f === p.mainFrame()) navs++; };
  p.on("framenavigated", onNav);
  await fn(); await sleep(ms);
  p.off("framenavigated", onNav);
  return navs === 0;
}

(async () => {
  const b = await chromium.launch();

  console.log("1. An uninvited signed-in account on /progress-photos/");
  { const reqs = [];
    const { ctx, p, errors } = await H.open(b, Object.assign({}, SEED, { dbOpts: { member: false }, wait: 2500, before: async (c) => c.on("request", (q) => reqs.push(q.url())) }));
    const card = await p.$eval(".mb-invite .mb-card", (e) => getComputedStyle(e).backgroundColor).catch(() => "");
    ok(!!card && card !== "rgba(0, 0, 0, 0)" && card !== "transparent", "uninvited: the styled 'Not open yet' card shows (members.css loaded, background " + card + ")");
    const tx = await text(p, "#photos");
    ok(/progress photos/i.test(tx) && /open to this account/i.test(tx), "uninvited: the card says progress photos aren't open to this account");
    ok(!(await p.$('#photos [data-act="add"]')) && !/Add photos/.test(tx), "uninvited: no 'Add photos' control");
    ok(!reqs.some((u) => /\/storage\/v1\//.test(u)), "uninvited: no Storage request");
    ok(!reqs.some((u) => /\/rest\/v1\/progress_photo/.test(u)), "uninvited: the photo tables are never read");
    ok(!(await p.$(".mb-tabs")), "uninvited: no member tabs");
    ok(!errors.length, "uninvited: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("2. The membership check can't answer: the error variant and its 'Try again'");
  { const db = H.seed(SEED); db.failNext["rpc/member_me"] = 1;
    const { ctx, p } = await H.open(b, Object.assign({}, SEED, { db, wait: 2500 }));
    ok(/couldn.t check your account/i.test(await text(p, "#photos")), "member_me 503: the 'couldn't check' invite variant shows");
    const btn = await p.$eval('#photos .mb-invite button.mb-btn', (x) => ({ act: x.getAttribute("data-act"), onclick: x.hasAttribute("onclick"), text: x.textContent.trim() })).catch(() => null);
    ok(!!btn && btn.act === "mb-reload" && !btn.onclick && btn.text === "Try again", "member_me 503: 'Try again' has data-act=mb-reload and no onclick attribute [" + JSON.stringify(btn) + "]");
    ok(!(await p.$('#photos [data-act="add"]')), "member_me 503: no upload control");
    const nav = p.waitForNavigation({ timeout: 6000 }).then(() => true, () => false);
    await p.click('#photos [data-act="mb-reload"]', { timeout: 3000 }).catch(() => {});
    ok(await nav, "member_me 503: 'Try again' reloads the page");
    ok(await until(() => photosShown(p)), "member_me 503: after the reload (check answers) the photos show");
    await ctx.close(); }

  console.log("3. A member revoked mid-session");
  { // delete: the photo rpc answers 403 once the account is off the list
    const { ctx, p, db } = await H.open(b, Object.assign({}, SEED, { wait: 2500 }));
    ok(await until(() => photosShown(p)), "revoked: a member sees the photos first");
    db.member = false; db.failNext["rpc/delete_progress_photos"] = rls403();
    await p.click('[data-act="menu"]'); await sleep(200); await p.click('[data-act="m-del-photo"]'); await sleep(200); await p.click('[data-act="del-yes"]');
    ok(await until(async () => !!(await p.$("#photos .mb-invite"))), "revoked (delete refused 403): the invite screen shows");
    ok(!NO_CONN.test(await p.textContent("body")), "revoked (delete refused 403): never 'Check your connection'");
    ok(!(await p.$("dialog[open]")), "revoked (delete refused 403): the sheet is closed");
    await ctx.close(); }
  { // date: the members-only policy matches no rows (an update answers [] without an error)
    const { ctx, p, db } = await H.open(b, Object.assign({}, SEED, { wait: 2500 }));
    db.member = false;
    await p.click('[data-act="menu"]'); await sleep(200); await p.click('[data-act="m-date"]'); await sleep(200);
    await p.fill('input[name="pp-date"]', H.iso(5)); await p.click('[data-act="date-save"]');
    ok(await until(async () => !!(await p.$("#photos .mb-invite"))), "revoked (date change matched no rows): the invite screen shows");
    ok(!NO_CONN.test(await p.textContent("body")), "revoked (date change): never 'Check your connection'");
    await ctx.close(); }
  { // adjust: the same, on progress_photos
    const { ctx, p, db } = await H.open(b, Object.assign({}, SEED, { wait: 2500 }));
    db.member = false;
    await p.click('[data-act="menu"]'); await sleep(200); await p.click('[data-act="m-adjust"]'); await sleep(300);
    await p.click('[data-act="adj-move"][data-v="left"]').catch(() => {}); await p.click('[data-act="adj-save"]');
    ok(await until(async () => !!(await p.$("#photos .mb-invite"))), "revoked (adjust matched no rows): the invite screen shows");
    await ctx.close(); }
  { // load: the page's own 'Try again' after the account went off the list (403 on the read)
    const db = H.seed(SEED); db.failNext.progress_photos = 1;
    const { ctx, p } = await H.open(b, Object.assign({}, SEED, { db, wait: 2500 }));
    ok(/Couldn.t load your photos/.test(await text(p, "#photos")), "revoked (load): the first load fails with 'Couldn't load your photos'");
    db.member = false; db.failNext.progress_photos = rls403();
    await p.click('#photos [data-act="reload"]');
    ok(await until(async () => !!(await p.$("#photos .mb-invite"))), "revoked (load refused 403): the invite screen shows");
    ok(!NO_CONN.test(await p.textContent("body")), "revoked (load refused 403): never 'Check your connection'");
    await ctx.close(); }
  { // still a member: a refusal is the account copy, never the connection copy
    const { ctx, p, db } = await H.open(b, Object.assign({}, SEED, { wait: 2500 }));
    db.failNext["rpc/delete_progress_photos"] = rls403();
    await p.click('[data-act="menu"]'); await sleep(200); await p.click('[data-act="m-del-photo"]'); await sleep(200); await p.click('[data-act="del-yes"]');
    ok(await until(async () => /can.t save photos right now/i.test(await text(p, "dialog[open] .pf-err"))), "still a member (delete refused 403): the account copy, after asking member_me and photo_usage");
    ok(!(await p.$("#photos .mb-invite")) && !NO_CONN.test(await p.textContent("body")), "still a member (delete refused 403): no invite screen, never 'Check your connection'");
    ok(db.log.some((l) => /rpc\/member_me/.test(l)) && db.log.some((l) => /rpc\/photo_usage/.test(l)), "still a member (delete refused 403): member_me and photo_usage were asked");
    await ctx.close(); }

  console.log("4. The photos page's own retry stays in place (data-act=reload, apart from the invite's mb-reload)");
  { const db = H.seed(SEED); db.failNext.progress_photos = 1;
    const { ctx, p } = await H.open(b, Object.assign({}, SEED, { db, wait: 2500 }));
    ok(/Couldn.t load your photos/.test(await text(p, "#photos")), "load error: 'Couldn't load your photos' with Try again");
    const before = db.log.filter((l) => /^GET \/rest\/v1\/progress_photos/.test(l)).length;
    ok(await noNavigation(p, 2000, () => p.click('#photos [data-act="reload"]')), "load error: Try again doesn't navigate (2 s)");
    ok(db.log.filter((l) => /^GET \/rest\/v1\/progress_photos/.test(l)).length > before && await photosShown(p), "load error: Try again reads progress_photos again and shows the photos");
    await ctx.close(); }
  { const db = H.seed(SEED); db.failNext["rpc/member_me"] = 1;
    const { ctx, p } = await H.open(b, Object.assign({}, SEED, { db, wait: 2500 }));
    ok(!!(await p.$('#photos [data-act="mb-reload"]')), "after the invite error: its 'Try again' was on this page");
    // the check answers again and the account signs back in on the page; this time the photos fail to load once
    db.failNext.progress_photos = 1;
    await p.evaluate(() => { window.BMPhotos.state().lastUser = null; document.dispatchEvent(new Event("bm:auth-change")); });
    ok(await until(async () => /Couldn.t load your photos/.test(await text(p, "#photos"))), "after the invite error: the load error shows");
    ok(await noNavigation(p, 2000, () => p.click('#photos [data-act="reload"]')), "after the invite error: the page's Try again still doesn't navigate (2 s)");
    ok(await until(() => photosShown(p)), "after the invite error: Try again shows the photos");
    await ctx.close(); }

  console.log("5. Member chrome on the photos page");
  { const { ctx, p } = await H.open(b, Object.assign({}, SEED, { wait: 2500 }));
    const tabs = await p.$$eval(".mb-tabs .mb-tab", (e) => e.map((a) => ({ t: a.textContent.trim(), cur: a.getAttribute("aria-current") })));
    ok(tabs.length >= 3 && tabs.some((x) => x.t === "Profile" && x.cur === "page") && tabs.filter((x) => x.cur === "page").length === 1, "member: the tab bar shows with Profile selected [" + JSON.stringify(tabs) + "]");
    ok((await p.$eval(".site-header .mb-back", (a) => a.getAttribute("href")).catch(() => null)) === "/profile/" && await p.isVisible(".site-header .mb-back"), "member: a back link to /profile/");
    ok(await p.isVisible(".site-footer .peek-guy") && !(await p.isVisible(".site-header .nav").catch(() => false)), "member: the site's footer, no Calculators menu");
    await ctx.close(); }
  { // from the profile to the photos page in one tap on its Photos key (A9a direction 2), at 390x844: the public
    // header nav never shows and the footer never rides up into the first view while the page loads, sampled on every mutation and animation frame from the first one
    const { ctx, p } = await H.open(b, { path: "/profile/", viewport: { width: 390, height: 844 }, sessions: SEED.sessions, photos: SEED.photos, wait: 2500 });
    await ctx.addInitScript(() => {
      if (!/^\/progress-photos\//.test(location.pathname)) return;
      window.__pub = []; const seen = (el) => !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
      const check = () => { const n = document.querySelector(".site-header .nav"), f = document.querySelector(".site-footer"); if (seen(n)) window.__pub.push("nav"); if (seen(f) && scrollY < 2 && f.getBoundingClientRect().top < innerHeight - 90) window.__pub.push("footer"); };
      new MutationObserver(check).observe(document, { childList: true, subtree: true, attributes: true });
      const loop = () => { check(); if (performance.now() < 6000) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    });
    ok(!!(await p.$(".mb-tabs")), "profile: the member tabs are on (the shell is remembered for this tab)");
    const key = '#profile .a9a-2 a[href="/progress-photos/"]';
    ok(!!(await p.$(key)), "profile: the Photos key links to /progress-photos/");
    await Promise.all([p.waitForNavigation({ timeout: 8000 }).catch(() => {}), p.click(key)]); await sleep(3000);
    ok(new URL(p.url()).pathname === "/progress-photos/", "profile > progress photos: one tap on the Photos key reaches /progress-photos/ (" + new URL(p.url()).pathname + ")");
    const pub = await p.evaluate(() => window.__pub || ["no sampler"]);
    ok(pub.length === 0, "profile > progress photos: the public Calculators menu never shows and the footer stays below the first view [" + JSON.stringify(pub.slice(0, 4)) + "]");
    ok(!!(await p.$(".mb-tabs")) && await photosShown(p), "profile > progress photos: the tab bar stays and the photos show");
    await ctx.close(); }

  console.log("5b. The old measurements link (/body-measurements/ and Habits' 'Log one') on the test site");
  { const { ctx, p } = await H.open(b, { path: "/profile/?open=measurements", wait: 3000 });
    ok(await until(async () => !!(await p.$("dialog.ms-sheet[open]"))), "test site: /profile/?open=measurements opens the measurements sheet");
    ok(!/open=/.test(p.url()), "test site: the open=measurements parameter is taken off the address");
    await ctx.close(); }
  ok(/\["measure", [^\n]*"\/profile\/\?open=measurements", "Log one"\]/.test(fs.readFileSync(path.join(__dirname, "../assets/js/habits/app.js"), "utf8")), "Habits: the measurement reward's 'Log one' links to /profile/?open=measurements");

  console.log("6. Signed out in an in-app browser (Instagram)");
  { const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0 (iPhone14,5; iOS 17_0)";
    const { ctx, p } = await H.open(b, Object.assign({}, SEED, { signedOut: true, ctxOpts: { userAgent: UA }, wait: 2500 }));
    const tx = await text(p, "#photos");
    // C28: the shared sign-in component (BMAuth.mountSignIn) renders here, with the email-code form already open
    ok(await p.evaluate(() => typeof (window.BMAuth && window.BMAuth.mountSignIn)) === "function", "Instagram, signed out: the sign-in comes from BMAuth.mountSignIn (C28)");
    ok(/Continue with email|We sent|Send code/i.test(tx) && await p.isVisible('#photos .pf-signin .bm-signin input[type=email]'), "Instagram, signed out: the email-code form is open in /progress-photos/'s sign-in panel");
    ok(await p.isVisible('#photos .pf-signin [data-si="copy"]') && (await text(p, '#photos [data-si="copy"]')) === "Copy link", "Instagram, signed out: a Copy link button (secondary)");
    // P1's sign-in component: in an in-app browser it says Google sign-in doesn't work there and opens the email code form
    ok(/Google sign-in doesn.t work inside Instagram.s browser/.test(tx) && await p.isVisible("#photos .pf-signin input[type=email]"), "Instagram, signed out: the email code form, and why Google isn't offered");
    ok(!(await p.$("#photos .bm-google")), "Instagram, signed out: no Google button");
    await ctx.close(); }

  await b.close();

  console.log("7. Emulated live hosts (bodymath.io, trainbloom-calculators.vercel.app)");
  const LIVE = ["bodymath.io", "trainbloom-calculators.vercel.app"];
  const lb = await chromium.launch({ args: ["--host-resolver-rules=" + LIVE.map((h) => "MAP " + h + " 127.0.0.1:" + PORT).join(", "),
    "--unsafely-treat-insecure-origin-as-secure=" + LIVE.map((h) => "http://" + h).join(",")] });
  const HSTS = /\.vercel\.app$/, origin = (h) => (HSTS.test(h) ? "https://" : "http://") + h;
  const LAYOUT = fs.readFileSync(path.join(__dirname, "../assets/js/layout.js"), "utf8");
  async function live(host, o) {
    const reqs = [], db = H.seed(SEED);
    const ctx = await lb.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    ctx.on("request", (q) => reqs.push(q.url()));
    await F.install(ctx, PROD, db, UID);
    // vercel.app is on Chromium's HSTS preload list, so the alias is always https: its requests are answered from the
    // local server through the route (the page still runs on https://trainbloom-calculators.vercel.app)
    if (HSTS.test(host)) await ctx.route("https://" + host + "/**", async (r) => { const u = new URL(r.request().url()); r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); });
    await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
    if (o.flags) await ctx.route("**/assets/js/layout.js", (r) => r.fulfill({ contentType: "application/javascript", body: LAYOUT.replace(/var ACCOUNTS_LIVE = (?:true|false);/, "var ACCOUNTS_LIVE = " + !!o.flags.accounts + ";").replace(/var PHOTOS_LIVE = false;/, "var PHOTOS_LIVE = " + !!o.flags.photos + ";") }));
    await ctx.addInitScript((s) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } }, F.session(UID, "t@example.com"));
    const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(origin(host) + (o.path || "/progress-photos/")); await sleep(3000);
    return { ctx, p, reqs, errors, db };
  }
  const supa = (reqs) => reqs.filter((u) => /^https:\/\/[a-z0-9-]+\.supabase\.co\//.test(u));
  // As shipped: with accounts on, a signed-in page may ask for its own account; nothing may ask for photos or measurements,
  // the tables, their storage or /api/photos. With accounts off, nothing asks Supabase anything.
  const ACCOUNTS = /var ACCOUNTS_LIVE = true;/.test(LAYOUT);
  const barred = (reqs) => ACCOUNTS ? reqs.filter((u) => (/^https:\/\/[a-z0-9-]+\.supabase\.co\//.test(u) && /\/storage\/|photo|measurement/i.test(u)) || /\/api\/photos/.test(u)) : supa(reqs);
  for (const host of LIVE) {
    { const { ctx, p, reqs } = await live(host, {});
      ok(/aren.t available yet/.test(await text(p, "#photos")), host + ", default flags: 'Progress photos aren't available yet'");
      ok(barred(reqs).length === 0, host + ", default flags: no request for " + (ACCOUNTS ? "photos or measurements" : "anything on *.supabase.co") + (barred(reqs).length ? " (" + barred(reqs)[0] + ")" : ""));
      ok((await p.evaluate(() => window.BM_PHOTOS_LIVE)) === false, host + ", default flags: window.BM_PHOTOS_LIVE is false");
      await p.goto(origin(host) + "/progress-photos/?photos=1&photos_live=1&BM_PHOTOS_LIVE=1"); await p.evaluate(() => { try { localStorage.setItem("bm.photos", "1"); localStorage.setItem("BM_PHOTOS_LIVE", "true"); } catch (e) {} });
      await p.reload(); await sleep(2500);
      ok(/aren.t available yet/.test(await text(p, "#photos")) && barred(reqs).length === 0, host + ", default flags: a URL parameter or localStorage key doesn't turn photos on");
      await ctx.close(); }
    { const { ctx, p, reqs } = await live(host, { flags: { accounts: false, photos: true } });
      ok(/aren.t available yet/.test(await text(p, "#photos")) && supa(reqs).length === 0, host + ", only PHOTOS_LIVE true: still not available, no Supabase request");
      await ctx.close(); }
  }
  for (const host of LIVE) { const { ctx, p, reqs, errors } = await live(host, { flags: { accounts: true, photos: true } });
    ok(await until(() => photosShown(p)), host + ", ACCOUNTS_LIVE and PHOTOS_LIVE true: the photos load from the production project");
    const a = await p.evaluate(() => ({ photos: window.BMAuth && window.BMAuth.photos, features: typeof (window.BMAuth && window.BMAuth.features) }));
    ok(a.photos === true && a.features === "undefined", host + ", both switches on: window.BMAuth.photos === true and BMAuth.features doesn't exist [" + JSON.stringify(a) + "]");
    ok(supa(reqs).every((u) => u.startsWith(PROD + "/")), host + ", both switches on: only the production project is asked");
    ok(!errors.length, host + ", both switches on: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // accounts live, photos not: the old measurements link says so instead of doing nothing
    const { ctx, p } = await live("bodymath.io", { flags: { accounts: true, photos: false }, path: "/profile/?open=measurements" });
    ok(await until(async () => (await text(p, ".bm-toast")) === "Measurements aren't available yet."), "bodymath.io, ACCOUNTS_LIVE only: /profile/?open=measurements toasts 'Measurements aren't available yet.'");
    ok(!/open=/.test(p.url()) && !(await p.$("dialog.ms-sheet[open]")), "bodymath.io, ACCOUNTS_LIVE only: no measurements sheet, and the parameter is taken off the address");
    ok((await p.evaluate(() => window.BMAuth && window.BMAuth.photos)) === false, "bodymath.io, ACCOUNTS_LIVE only: BMAuth.photos is false");
    await ctx.close(); }
  { // both switches on (F9): measurements work on production, from the profile's Measure key, saving to the production project
    const { ctx, p, reqs, db, errors } = await live("bodymath.io", { flags: { accounts: true, photos: true }, path: "/profile/" });
    ok(await until(async () => !!(await p.$('#profile [data-act="measure"]'))), "bodymath.io, both switches on: the profile shows the Measure key");
    await p.click('#profile [data-act="measure"]').catch(() => {});
    ok(await until(async () => !!(await p.$("dialog.ms-sheet[open] #ms-in-waist"))), "bodymath.io, both switches on: one tap on the Measure key opens the measurements sheet");
    if (await p.$("dialog.ms-sheet[open] #ms-in-waist")) { await p.fill("#ms-in-waist", "33.2"); await p.click(".ms-save"); }
    ok(await until(() => Promise.resolve(db.tables.body_measurements.some((r) => r.kind === "waist" && +r.value === 33.2))), "bodymath.io, both switches on: a waist reading saves to the production project");
    ok(supa(reqs).length > 0 && supa(reqs).every((u) => u.startsWith(PROD + "/")), "bodymath.io, both switches on: the measurements sheet asks only the production project");
    ok(!errors.length, "bodymath.io, both switches on, measurements: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  await lb.close();
  t.done();
})().catch((e) => { console.error(e); process.exit(1); });
