// P1: the sign-in component (BMAuth.mountSignIn) on every surface: Google plus a 6-digit email code.
// Stand-in staging project from tests/members-harness.js; POST /auth/v1/otp and /auth/v1/verify are answered locally.
// No real sign-in service, no real email. Run: BASE=http://localhost:8765 node tests/signin.browser.js
// Covers: menu contents, Escape and focus, 48px hit boxes and overlaps (tests/lib/hitbox.js), the legal line's links,
// the in-app UA matrix on every surface, a late auth.js, the in-app save round trip (and closing the sheet right after
// verifying, or at step 2), a cold client, window blur / hidden tab, OTP and OAuth error copy with the 60 s wait,
// field attributes and boundaries, analytics privacy, failure reports (BMReport, no email or code) and scoped axe;
// step 2 on every surface (boundaries over page field rules, 48px boxes), step 2 begun in the menu then the save
// sheet, the tracker's sign-in entry points, and stale or orphaned OAuth returns.
// The round trip starts with no health consent (consent:false): after the code, the first save asks ('I agree'), and
// one health_consents row, one saved_results row and an empty bm.saveQueue follow.
"use strict";
const { chromium } = require("playwright");
const { member } = require("./members-harness");
const { hitbox, targets48 } = require("./lib/hitbox");
const PT = require("./lib/pending").pendingTracker((c, m) => ok(c, m), "signin");   // controls waiting on approval A3b, with a stale check
const { axe } = require("./lib/axe");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UA = {
  chrome: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0.0 (iPhone14,2; iOS 17_5; en_US; en; scale=3.00; 1170x2532)",
  tiktok: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A.240505.005) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 trill_340005 BytedanceWebview/d8a21c6",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0.0.36.105;FBBV/601234;FBDV/iPhone14,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5]",
  snapchat: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.0.0.40 (like Safari/8617.2.4.10.8, panda)",
  threads: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 330.0.0.20.103 (iPhone14,2; iOS 17_5; en_US)",
  androidWv: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36",
  wkwebview: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
};
const SB = "https://bmreview.supabase.co";
const CALC = "/protein-calculator-1/";
const LIB = "**/assets/js/vendor/supabase-js-*.js";
const COPY = {
  badCode: "That code didn\u2019t work or has expired. Check it, or send a new one.",
  tooMany: "Too many tries. Wait a minute, then send a new code.",
  paused: "New sign-ups are paused right now. The calculators are still free, and your result is kept on this device.",
  cancelled: "Sign-in was cancelled.",
  oauthOther: "Sign-in didn\u2019t finish. Try again, or sign in with your email.",
};

// a signed-out visitor on the stand-in; verify answers with the account's session; otp (if given) overrides /otp
async function visit(b, o = {}) {
  const m = await member(b, Object.assign({ signedIn: false, seed: "empty", width: 390, ua: UA.chrome }, o));
  const p = m.page;
  m.otp = []; m.verify = [];
  await p.route(SB + "/auth/v1/otp**", async (r) => {
    m.otp.push(r.request().postData() || "");
    const f = m.otpReply && m.otpReply.shift();
    await r.fulfill(f || { status: 200, contentType: "application/json", body: "{}" });
  });
  await p.route(SB + "/auth/v1/verify**", async (r) => {
    m.verify.push(r.request().postData() || "");
    const f = m.verifyReply && m.verifyReply.shift();
    await r.fulfill(f || { status: 200, contentType: "application/json", body: JSON.stringify(m.session) });
  });
  return m;
}
const err = (status, body) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
async function settle(p, url, sel) { await p.goto(url); if (sel) await p.waitForSelector(sel, { timeout: 15000 }); await sleep(400); }
async function openMenu(p) { await p.waitForSelector(".bm-acct-btn", { timeout: 15000 }); await p.click(".bm-acct-btn"); await p.waitForSelector("dialog.bm-signsheet[open] .bm-signin"); await sleep(750); }   // the footer's "sign in" and its sheet, risen
async function calcAndSave(p) {
  await p.waitForSelector("#weight", { timeout: 15000 }); await sleep(600);
  await p.fill("#weight", "187"); await p.click("#form button[type=submit]");
  await p.waitForSelector(".bm-save [data-act=save]", { timeout: 15000 });
  await p.evaluate(() => document.querySelector(".bm-save").scrollIntoView({ block: "center" }));
  await p.click(".bm-save [data-act=save]");
  await p.waitForSelector("dialog.mb-sheet[open] .bm-signin", { timeout: 10000 });
  const seen = await p.evaluate(() => performance.now()); await sleep(400);
  return seen;   // page time when the sheet was first seen: its tap guard started no later than this
}
// 'Maybe later' and X ignore taps for 650 ms after the save sheet opens (assets/js/signin.js guardMs, 300 with reduced
// motion; members-saves.browser.js 7c covers it). A click must land after that, measured in page time from `seen`, or
// it is swallowed and the sheet stays open. The sheet's 620 ms slide-in alone left a margin of about 25 ms.
const pastSheetGuard = (p, seen) => p.waitForFunction((t) => performance.now() - t > 650, seen, { timeout: 5000 });
// is a Google button visible inside scope? / does an email form exist there?
const googleShown = (p, scope) => p.evaluate((s) => [...document.querySelectorAll(s + " .bm-google")].some((g) => { const r = g.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(g).visibility !== "hidden"; }), scope);
const emailField = (p, scope) => p.$(scope + ' .bm-signin input[type=email][autocomplete=email]');
async function sendCode(p, scope, email) {
  const f = await emailField(p, scope);
  if (!f) return false;
  await f.fill(email);
  await p.click(scope + ' [data-si="send"]');
  try { await p.waitForSelector(scope + " .bm-signin input[autocomplete=one-time-code]", { timeout: 8000 }); return true; } catch (e) { return false; }
}
const queueLen = (p) => p.evaluate(() => { try { return JSON.parse(localStorage.getItem("bm.saveQueue") || "[]").length; } catch (e) { return -1; } });
// a field's border against the first opaque background behind it (WCAG 1.4.11), its border width and its box
const fieldEdge = (p, sel) => p.evaluate((s) => {
  const f = document.querySelector(s); if (!f) return null;
  const cs = getComputedStyle(f), r = f.getBoundingClientRect();
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  let n = f.parentElement, bg = null;
  while (n) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.9)) { bg = c; break; } n = n.parentElement; }
  bg = bg || [255, 255, 255];
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = lum(rgb(cs.borderTopColor)), bb = lum(bg);
  return { ratio: (Math.max(a, bb) + 0.05) / (Math.min(a, bb) + 0.05), w: parseFloat(cs.borderTopWidth), bw: r.width, bh: r.height, color: cs.borderTopColor };
}, sel);
const toastAfter = async (p, ms) => { await sleep(ms); return p.evaluate(() => { const t = document.querySelector(".bm-toast.on"); return t ? t.textContent : ""; }); };
const cardText = (p) => p.evaluate(() => { const c = document.querySelector(".bm-save"); return c ? c.innerText.replace(/\s+/g, " ").trim() : ""; });

(async () => {
  const b = await chromium.launch();
  const BASE = process.env.BASE || "http://localhost:8765";

  // ---------- 1. desktop Chrome: the menu, Escape, hit boxes ----------
  console.log("The sign-in sheet (desktop Chrome UA)");
  for (const width of [390, 360, 1280]) {
    const m = await visit(b, { width, height: width > 500 ? 900 : 844 }); const p = m.page;
    await settle(p, BASE + CALC);
    await openMenu(p);
    ok(await googleShown(p, "dialog.bm-signsheet[open]") && /Continue with email/i.test(await p.textContent("dialog.bm-signsheet[open]")), `${width}: the sheet shows Google and 'Continue with email'`);
    await p.click('dialog.bm-signsheet[open] [data-si="open"]');
    await p.waitForSelector("dialog.bm-signsheet[open] input[type=email]"); await sleep(450);   // the sheet grows to its new height
    const t = PT.note(await targets48(p, "dialog.bm-signsheet", { pending: PT.list }));
    ok(t.boxes.length >= 6 && !t.small.length, `${width}: every control in the sheet (${t.boxes.length}, the legal links too) has a 48x48 hit box` + (t.pendingSmall.length ? " (pending: " + t.pendingSmall.join("; ") + ")" : "") + (t.small.length ? " (small: " + t.small.join("; ") + ")" : ""));
    ok(!t.overlaps.length, `${width}: no two hit boxes in the sheet overlap` + (t.overlaps.length ? " (" + t.overlaps.map((x) => x.join(" / ")).join("; ") + ")" : ""));
    ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= width, `${width}: no hit area widens the page`);
    if (width === 390) {
      const ar = await p.evaluate(() => { const b = document.querySelector(".bm-acct-btn"), d = document.querySelector("dialog.bm-signsheet"), h = document.getElementById(d.getAttribute("aria-labelledby")); return { hp: b.getAttribute("aria-haspopup"), exp: b.getAttribute("aria-expanded"), name: (h ? h.textContent : d.getAttribute("aria-label") || "").trim(), modal: d.matches(":modal") }; });
      ok(ar.hp === "dialog" && ar.exp === null && ar.modal && ar.name === "Sign in", "the sign-in button says it opens a dialog, and the sheet is a modal named 'Sign in' " + JSON.stringify(ar));
      const v = await axe(p, ["dialog.bm-signsheet"]);
      ok(!v.length, "axe (WCAG 2.2 AA) inside the sign-in sheet: 0 violations " + JSON.stringify(v));
      await p.focus("dialog.bm-signsheet[open] input[type=email]");
      await p.keyboard.press("Escape"); await sleep(900);
      ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("bm-acct-btn") && !document.querySelector("dialog.bm-signsheet")), "Escape closes the sheet and returns focus to the sign-in button");
      await p.keyboard.press("Escape");
      ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("bm-acct-btn")), "Escape with everything closed leaves focus where it is (never .nav-toggle)");
    }
    if (width === 1280) { const v = await axe(p, ["dialog.bm-signsheet"]); ok(!v.length, "1280: axe inside the sign-in sheet: 0 violations " + JSON.stringify(v)); }
    ok(!m.errors.length, `${width}: no page errors ` + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    const m = await visit(b, { width: 390 }); const p = m.page;
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    await p.click('.pf-signin [data-si="open"]');
    await p.focus(".pf-signin input[type=email]");
    await p.keyboard.press("Escape");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.matches(".pf-signin input[type=email]")), "/profile/: Escape typed in the email field keeps focus in that field, not on .nav-toggle");
    await m.ctx.close();
  }

  // ---------- 2. legal line: wording, link hit boxes, neighbours ----------
  console.log("Legal line");
  for (const width of [360, 390]) {
    const surfaces = [
      ["save sheet", CALC, async (p) => { await calcAndSave(p); await p.click('dialog.mb-sheet[open] [data-si="open"]'); }, "dialog.mb-sheet[open] .bm-signin"],
      ["/profile/ panel", "/profile/", async (p) => { await p.waitForSelector(".pf-signin .bm-signin"); await p.click('.pf-signin [data-si="open"]'); }, ".pf-signin .bm-signin"],
      ["tracker sheet", "/trending-weight-tracker/", async (p) => { await p.waitForSelector("[data-act=start]", { timeout: 15000 }); await p.click("[data-act=start]"); await p.waitForSelector("dialog.mb-sheet[open] .bm-signin"); await p.click('dialog.mb-sheet[open] [data-si="open"]'); }, "dialog.mb-sheet[open] .bm-signin"],
    ];
    for (const [name, url, open, scope] of surfaces) {
      const m = await visit(b, { width }); const p = m.page;
      await settle(p, BASE + url); await open(p); await p.waitForSelector(scope + " .bm-legal a"); await sleep(500);
      const want = "By continuing you agree to the Terms and Privacy Policy.";   // the age moved to the health-data sheet (2026-12-23)
      const got = await p.evaluate((s) => document.querySelector(s + " .bm-legal").textContent.replace(/\s+/g, " ").trim(), scope);
      ok(got === want, `${width} ${name}: the legal line is the A2 sentence with BMLegal.MIN_AGE ("${got}")`);
      const hrefs = await p.evaluate((s) => [...document.querySelectorAll(s + " .bm-legal a")].map((a) => a.getAttribute("href")).join(" "), scope);
      ok(hrefs === (await p.evaluate(() => BMLegal.TERMS_URL + " " + BMLegal.PRIVACY_URL)), `${width} ${name}: the links are BMLegal.TERMS_URL and PRIVACY_URL`);
      const links = await p.$$(scope + " .bm-legal a"); const res = [];
      const boxes = []; for (const l of links) boxes.push(await hitbox(p, l));
      for (let i = 0; i < links.length; i++) {
        const bx = boxes[i];
        const corners = [[bx.x + 1, bx.y + 1], [bx.x + bx.w - 1, bx.y + 1], [bx.x + 1, bx.y + bx.h - 1], [bx.x + bx.w - 1, bx.y + bx.h - 1]];
        const hits = await p.evaluate(({ c, s, i }) => { const a = document.querySelectorAll(s + " .bm-legal a")[i]; return c.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && (e === a || a.contains(e)); }); }, { c: corners, s: scope, i });
        res.push(bx.w >= 47.5 && bx.h >= 47.5 && hits.every(Boolean));
      }
      ok(res.length === 2 && res.every(Boolean), `${width} ${name}: each legal link's 48x48 box answers taps at all four corners (${boxes.map((x) => x.w.toFixed(0) + "x" + x.h.toFixed(0)).join(", ")})`);
      const neigh = await p.evaluate((s) => {
        const ls = [...document.querySelectorAll(s + " .bm-legal a")], mid = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
        const own = (e) => { const [x, y] = mid(e); const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); };
        const above = [...document.querySelectorAll(s + " button, " + s + " input")].filter((e) => e.getBoundingClientRect().height > 0).pop();
        return { links: ls.every(own), above: above ? own(above) : false };
      }, scope);
      ok(neigh.links && neigh.above, `${width} ${name}: each link's centre and the control above still answer as themselves`);
      await m.ctx.close();
    }
  }

  // ---------- 3. in-app UA matrix: no Google button, a working email form, on every surface ----------
  console.log("In-app browsers");
  for (const [who, ua] of Object.entries(UA)) {
    if (who === "chrome") continue;
    const m = await visit(b, { ua }); const p = m.page; const seen = [];
    await settle(p, BASE + CALC); await openMenu(p);
    seen.push(["menu", !(await googleShown(p, "dialog.bm-signsheet[open]")), await sendCode(p, "dialog.bm-signsheet[open]", who + "-menu@example.com")]);
    await settle(p, BASE + CALC); await calcAndSave(p);
    seen.push(["save sheet", !(await googleShown(p, "dialog.mb-sheet[open]")), await sendCode(p, "dialog.mb-sheet[open]", who + "-save@example.com")]);
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    seen.push(["/profile/", !(await googleShown(p, ".pf-signin")), await sendCode(p, ".pf-signin", who + "-p@example.com")]);
    await settle(p, BASE + "/profile/character/", ".pf-signin .bm-signin");
    seen.push(["/profile/character/", !(await googleShown(p, ".pf-signin")), await sendCode(p, ".pf-signin", who + "-c@example.com")]);
    await settle(p, BASE + "/trending-weight-tracker/", ".wt-inapp .bm-signin");
    seen.push(["tracker box", !(await googleShown(p, "#wt-root, main")), await sendCode(p, ".wt-inapp", who + "-t@example.com")]);
    await settle(p, BASE + "/trending-weight-tracker/", "[data-act=start]");
    await p.click("[data-act=start]"); await p.waitForSelector("dialog.mb-sheet[open] .bm-signin");
    seen.push(["tracker sheet", !(await googleShown(p, "dialog.mb-sheet[open]")), await sendCode(p, "dialog.mb-sheet[open]", who + "-s@example.com")]);
    const bad = seen.filter((s) => !s[1] || !s[2]).map((s) => s[0] + (s[1] ? "" : " (Google shown)") + (s[2] ? "" : " (email form missing or not working)"));
    ok(!bad.length, `${who}: no Google button and a working email form on the menu, save sheet, /profile/, /profile/character/ and the tracker's box and sheet` + (bad.length ? ": " + bad.join(", ") : ""));
    ok(await p.evaluate(() => window.BMAuth.inApp === true && typeof window.BMAuth.appName === "string" && window.BMAuth.appName.length > 0), `${who}: BMAuth.inApp is true and appName is set`);
    ok(!m.errors.length, `${who}: no page errors ` + m.errors.join("; "));
    await m.ctx.close();
  }

  // ---------- 4. late auth.js on the tracker; accounts off ----------
  console.log("Late auth.js");
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await p.route("**/assets/js/auth.js*", async (r) => { await sleep(2000); await r.continue(); });
    await p.addInitScript(() => { window.__sawGoogle = 0; const tick = () => { const g = document.querySelector(".bm-google"); if (g && g.getBoundingClientRect().height > 0) window.__sawGoogle++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await p.goto(BASE + "/trending-weight-tracker/");
    await p.waitForSelector(".bm-signin input[type=email]", { timeout: 15000 }); await sleep(800);
    ok(await p.evaluate(() => window.__sawGoogle === 0), "Instagram, auth.js 2 s late: no Google button in any frame");
    ok(!m.errors.length, "late auth.js: no page error, and the email form appears once auth.js loads " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await p.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BM_HABITS_ENV={enabled:false};" }));
    await p.goto(BASE + "/trending-weight-tracker/"); await sleep(2500);
    const st = await p.evaluate(() => ({ en: window.BMAuth && window.BMAuth.enabled, inApp: window.BMAuth && window.BMAuth.inApp, app: window.BMAuth && window.BMAuth.appName, n: document.querySelectorAll(".bm-signin, .bm-google").length }));
    ok(st.en === false && st.inApp === true && st.app === "Instagram", "accounts off: the BMAuth stub still carries inApp and appName (" + JSON.stringify(st) + ")");
    ok(st.n === 0 && !m.errors.length, "accounts off: the tracker shows no sign-in control and throws no error " + m.errors.join("; "));
    await m.ctx.close();
  }

  // ---------- 5. the in-app save round trip ----------
  console.log("In-app save round trip (Instagram)");
  {
    const m = await visit(b, { ua: UA.instagram, consent: false }); const p = m.page;   // a new account: no health consent yet
    await settle(p, BASE + CALC); await calcAndSave(p);
    ok(!(await googleShown(p, "dialog.mb-sheet[open]")), "the save sheet has no Google button in Instagram");
    const note = await p.evaluate(() => (document.querySelector("dialog.mb-sheet[open] .bm-si-note") || {}).textContent || "");
    ok(note === "Google sign-in doesn\u2019t work inside Instagram\u2019s browser. Sign in with your email instead: we\u2019ll send you a 6-digit code." && !!(await p.$('dialog.mb-sheet[open] [data-si="copy"]')), "step 1 explains the in-app browser by name and keeps 'Copy link' as a secondary link");
    ok(await sendCode(p, "dialog.mb-sheet[open]", "new@example.com"), "Send code: step 2, the code field has focus " + (await p.evaluate(() => document.activeElement && document.activeElement.name)));
    ok(await p.evaluate(() => document.activeElement && document.activeElement.autocomplete === "one-time-code"), "focus moved to the code field");
    ok(!(await p.$("dialog.mb-sheet[open] .bm-si-note")), "step 2 drops the in-app explanation: the code is what matters");
    ok(m.otp.length === 1 && !/redirect/i.test(m.otp[0]) && /"create_user":true/.test(m.otp[0]), "one OTP request, shouldCreateUser, no redirect link (" + m.otp[0] + ")");
    await p.fill("dialog.mb-sheet[open] input[autocomplete=one-time-code]", "123456");   // no click: 6 digits verify by themselves
    const asked = await p.waitForSelector("dialog.mb-sheet[open] [data-hc=agree]", { timeout: 10000 }).then(() => true, () => false);
    ok(m.verify.length === 1 && /"token":"123456"/.test(m.verify[0]), "6 digits in the code field verify by themselves, once, with no click on Verify (" + m.verify.length + " verify requests)");
    ok(asked, "after the code, the first save asks for health consent (the sheet's 'I agree', [data-hc=agree])");
    if (asked) await p.click("dialog.mb-sheet[open] [data-hc=agree]");
    await p.waitForFunction(() => /Protein goal saved/.test((document.querySelector(".bm-save") || {}).innerText || ""), null, { timeout: 10000 }).catch(() => {});
    ok(/Protein goal saved/.test(await cardText(p)), "the card reaches 'Protein goal saved' in the same tab (" + (await cardText(p)) + ")");
    await p.waitForFunction(() => !document.querySelector("dialog.mb-sheet[open]"), null, { timeout: 5000 }).catch(() => {});
    ok(!(await p.$("dialog.mb-sheet[open]")), "the sheet closed itself after the code was verified");
    ok(m.db.saved_results.length === 1 && (await queueLen(p)) === 0, `saved_results holds 1 row and bm.saveQueue is empty (${m.db.saved_results.length}, ${await queueLen(p)})`);
    ok(m.db.health_consents.length === 1 && m.db.saved_results.length === 1 && (await queueLen(p)) === 0,
      `'I agree': exactly one health_consents row, one saved_results row, and bm.saveQueue is empty (${m.db.health_consents.length}, ${m.db.saved_results.length}, ${await queueLen(p)})`);
    ok(!m.errors.length, "round trip: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  // auto-verify: a pasted or AutoFilled "123 456" (one input event) and typing digit by digit each verify exactly once
  for (const [how, enter] of [["paste '123 456'", (p, sel) => p.fill(sel, "123 456")], ["typing 6 digits one by one", (p, sel) => p.type(sel, "123456", { delay: 60 })]]) {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    await sendCode(p, ".pf-signin", "auto@example.com");
    const sel = ".pf-signin input[autocomplete=one-time-code]";
    await enter(p, sel);
    await p.waitForFunction(() => !document.querySelector(".pf-signin input[autocomplete=one-time-code]"), null, { timeout: 8000 }).catch(() => {});
    await sleep(600);
    ok(m.verify.length === 1 && /"token":"123456"/.test(m.verify[0]), `${how}: exactly one verify request, for 123456, with no click (${m.verify.length}: ${m.verify.map((x) => (x.match(/"token":"[^"]*"/) || [""])[0]).join(", ")})`);
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + CALC); await calcAndSave(p);
    await sendCode(p, "dialog.mb-sheet[open]", "quick@example.com");
    await p.fill("dialog.mb-sheet[open] input[autocomplete=one-time-code]", "123456"); await p.keyboard.press("Escape");   // 6 digits verify by themselves
    await p.waitForFunction(() => /Protein goal saved/.test((document.querySelector(".bm-save") || {}).innerText || ""), null, { timeout: 10000 }).catch(() => {});
    ok(m.db.saved_results.length === 1, "verify, then Escape at once: saved_results still ends with 1 row (" + m.db.saved_results.length + ")");
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + CALC); await calcAndSave(p);
    await sendCode(p, "dialog.mb-sheet[open]", "later@example.com");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog.mb-sheet[open]"), null, { timeout: 5000 }).catch(() => {}); await sleep(300);
    ok((await queueLen(p)) === 1 && /Finish signing in to save this result\./.test(await cardText(p)), "closing the sheet at step 2 keeps the row queued; the card says 'Finish signing in to save this result.' (" + (await cardText(p)) + ")");
    ok(m.db.saved_results.length === 0, "nothing was uploaded without a verified code");
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + CALC); await pastSheetGuard(p, await calcAndSave(p));
    await p.click("dialog.mb-sheet[open] [data-act=later]");
    await p.waitForFunction(() => !document.querySelector("dialog.mb-sheet[open]"), null, { timeout: 5000 }).catch(() => {}); await sleep(300);
    ok((await queueLen(p)) === 0, "'Maybe later' at step 1 drops the queued row (as before) (bm.saveQueue length " + (await queueLen(p)) +
      ", sheet " + ((await p.$("dialog.mb-sheet[open]")) ? "still open" : "closed") + ", card: " + (await cardText(p)) + ")");
    await m.ctx.close();
  }

  // ---------- 6. step 2 survives a cold client, re-renders, blur and a hidden tab ----------
  console.log("Step 2 survives");
  for (const where of ["menu", "/profile/"]) {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    let release; const gate = new Promise((r) => { release = r; });
    await p.route(LIB, async (r) => { await gate; await r.continue(); });
    if (where === "menu") { await settle(p, BASE + CALC); await openMenu(p); } else await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    const scope = where === "menu" ? "dialog.bm-signsheet[open]" : ".pf-signin";
    await (await emailField(p, scope)).fill("cold@example.com");
    await p.click(scope + ' [data-si="send"]');
    await sleep(300); release();
    await p.waitForSelector(scope + " input[autocomplete=one-time-code]", { timeout: 10000 }).catch(() => {});
    await sleep(1500);   // the library loads, the client fires INITIAL_SESSION and auth events re-render
    ok(!!(await p.$(scope + " input[autocomplete=one-time-code]")) && /cold@example\.com/.test(await p.textContent(scope)), `cold client (${where}): step 2 and the email are still shown after supabase-js loads`);
    await p.evaluate(() => document.dispatchEvent(new CustomEvent("bm:auth-change", { detail: { user: null } }))); await sleep(300);
    ok(!!(await p.$(scope + " input[autocomplete=one-time-code]")), `${where}: an auth-change while still signed out keeps step 2`);
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    await settle(p, BASE + CALC); await openMenu(p);
    await p.click('dialog.bm-signsheet[open] [data-si="open"]');
    await sendCode(p, "dialog.bm-signsheet[open]", "mail@example.com");
    await p.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await sleep(400);
    ok(await p.evaluate(() => !!document.querySelector("dialog.bm-signsheet[open] input[autocomplete=one-time-code]") && /mail@example\.com/.test(document.querySelector("dialog.bm-signsheet[open]").textContent)), "window blur and a hidden tab: the sheet stays open with the code field and the typed email");
    await m.ctx.close();
  }

  // ---------- 6b. a phone's keyboard: the sheet stands on top of it, with the field and its button in view ----------
  console.log("The keyboard and the sign-in sheet");
  for (const height of [844, 640]) {
    const m = await visit(b, { ua: UA.chrome, height }); const p = m.page;
    await p.addInitScript(() => {   // no real keyboard here: the browser's report of one (visualViewport) is acted out
      const v = new EventTarget(); let up = 0; window.__keys = (h) => { up = h; v.dispatchEvent(new Event("resize")); };
      Object.defineProperties(v, { height: { get: () => innerHeight - up }, width: { get: () => innerWidth }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, pageTop: { get: () => scrollY }, scale: { get: () => 1 } });
      Object.defineProperty(window, "visualViewport", { configurable: true, get: () => v });
    });
    await settle(p, BASE + CALC); await openMenu(p);
    const D = "dialog.bm-signsheet[open]", box = (s) => p.evaluate((x) => { const r = document.querySelector(x).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; }, s);
    await p.click(D + ' [data-si="open"]'); await p.evaluate(() => window.__keys(336)); await sleep(700);
    const free = height - 336; let d = await box(D), f = await box(D + " input[type=email]"), k = await box(D + ' [data-si="send"]');
    ok(d.bottom === free && d.top >= 0 && f.top >= d.top && k.bottom <= free, `${height} tall, keyboard up: the sheet ends where the keyboard starts, the email field and Send code are in view ` + JSON.stringify({ free, d, f, k }));
    await sendCode(p, D, "keys@example.com"); await sleep(700);
    d = await box(D); f = await box(D + " input[autocomplete=one-time-code]"); k = await box(D + ' [data-si="verify"]');
    ok(d.bottom === free && d.top >= 0 && f.top >= d.top && k.bottom <= free, `${height} tall, keyboard up: and so are the code field and Verify ` + JSON.stringify({ free, d, f, k }));
    await p.evaluate(() => window.__keys(0)); await sleep(500); d = await box(D);
    ok(d.bottom === height, `${height} tall: with the keyboard gone the sheet is back on the bottom edge (${d.bottom})`);
    ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();
  }

  // ---------- 7. error copy and the 60 s wait ----------
  console.log("OTP error copy");
  const cases = [
    ["verify 403 otp_expired", null, err(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }), COPY.badCode, false],
    ["otp 429", err(429, { code: 429, error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }), null, COPY.tooMany, true],
    ["otp 422 signup_disabled", err(422, { code: 422, error_code: "signup_disabled", msg: "Signups not allowed for this instance" }), null, COPY.paused, false],
    ["otp 422 'Signups not allowed for otp'", err(422, { code: 422, msg: "Signups not allowed for otp" }), null, COPY.paused, false],
    ["otp 422 otp_disabled (code, API version 2024-01-01)", { status: 422, contentType: "application/json", headers: { "x-supabase-api-version": "2024-01-01", "access-control-expose-headers": "x-supabase-api-version" }, body: JSON.stringify({ code: "otp_disabled", message: "Email logins are disabled" }) }, null, COPY.paused, false],
    ["otp 500", err(500, { code: 500, msg: "Error sending magic link email" }), null, "Sign-in didn\u2019t finish. Try again.", true],
  ];
  for (const [name, otpR, verR, copy, reported] of cases) {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await p.addInitScript(() => { window.__rep = []; window.BMReport = (area, d) => window.__rep.push({ area, d }); });
    await p.clock.install();
    if (otpR) m.otpReply = [otpR];
    if (verR) m.verifyReply = [verR];
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    const f = await emailField(p, ".pf-signin"); await f.fill("me@x.com"); await p.click('.pf-signin [data-si="send"]');
    if (verR) {
      await p.waitForSelector(".pf-signin input[autocomplete=one-time-code]");
      await p.fill(".pf-signin input[autocomplete=one-time-code]", "654321");   // 6 digits verify by themselves
    }
    await p.waitForFunction(() => { const e = document.querySelector(".pf-signin .bm-si-err"); return e && e.textContent.trim(); }, null, { timeout: 8000 }).catch(() => {});
    const shown = await p.evaluate(() => { const e = document.querySelector(".pf-signin .bm-si-err"); return e ? e.textContent.trim() : ""; });
    ok(shown === copy, `${name}: shows "${copy}"` + (shown === copy ? "" : ` (got "${shown}")`));
    const btn = verR ? '.pf-signin [data-si="resend"]' : '.pf-signin [data-si="send"]';
    const d1 = await p.$eval(btn, (x) => x.disabled);
    await p.clock.runFor(58000);
    const d2 = await p.$eval(btn, (x) => x.disabled);
    await p.clock.runFor(3000);
    const d3 = await p.$eval(btn, (x) => x.disabled);
    ok(d1 && d2 && !d3, `${name}: '${verR ? "Send a new code" : "Send code"}' stays disabled for 60 s with a countdown, then works (${d1}, ${d2}, ${d3})`);
    const rep = await p.evaluate(() => window.__rep);
    const clean = rep.every((r) => !/me@x\.com|654321/.test(JSON.stringify(r)));
    if (reported) ok(rep.length === 1 && rep[0].area === "signin" && rep[0].d.step === "otp_send" && rep[0].d.status === +otpR.status && clean, `${name}: one BMReport('signin', {step:'otp_send', status}) with no email or code ` + JSON.stringify(rep));
    else ok(rep.length === 0, `${name}: the person's own error is not reported ` + JSON.stringify(rep));
    await m.ctx.close();
  }

  // The message was a toast behind the sheet, which is modal: nothing seemed to happen (Dec 2026)
  console.log("Google can't start (the sign-in library doesn't load): said where it was tapped");
  for (const width of [390, 1280]) for (const [name, url, scope] of [["the footer's sheet", CALC, "dialog.bm-signsheet[open]"], ["the save sheet", CALC, "dialog.mb-sheet[open]"], ["Profile", "/profile/", ".pf-signin"]]) {
    const m = await visit(b, { width, height: width > 500 ? 900 : 844 }), p = m.page, G = scope + ' [data-si="google"]', who = width + ", " + name; let down = true;
    await p.route(LIB, (r) => (down ? r.abort() : r.continue())); await settle(p, BASE + url);
    if (name === "the save sheet") await calcAndSave(p); else if (url === CALC) await openMenu(p); else await p.waitForSelector(G);
    const said = () => p.evaluate((s) => { const l = [...document.querySelectorAll(s + " .bm-si-err")].filter((e) => e.textContent), e = l[0]; if (!e) return ""; const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [l.length, e.getAttribute("role"), t === e, getComputedStyle(e).color, e.textContent].join("|"); }, scope);
    const line = "1|alert|true|rgb(196, 43, 60)|Sign-in didn't start. Check your connection and try again.";
    await p.click(G); await sleep(800); const first = await said(); ok(first === line, who + ": under the button, in red, nothing over it" + (first === line ? "" : " (" + first + ")"));
    ok(!(await toastAfter(p, 0)) && await p.evaluate(() => (document.activeElement || {}).getAttribute("data-si")) === "google", who + ": no toast, and focus stays on the button");
    const gone = await p.evaluate((g) => { document.querySelector(g).click(); return !document.querySelector(".bm-si-err"); }, G); await sleep(800); const again = await said(); ok(gone && again === line, who + ": cleared by the next tap, and back when that fails too");
    await p.click(scope + ' [data-si="open"]'); await sleep(500); const f = await emailField(p, scope); await f.fill("me@x.com"); ok(!(await said()) && await f.evaluate((e) => !e.hasAttribute("aria-invalid")), who + ": gone once they go for email instead, whose field isn't blamed");
    if (name === "the footer's sheet") { await p.click(G); await sleep(800); const v = await axe(p, ["dialog.bm-signsheet"]); ok((await said()) === line && !v.length, who + ": axe with the message in it: 0 violations " + JSON.stringify(v)); down = false; await p.route(SB + "/auth/v1/authorize**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "Google" })); await p.click(G); await p.waitForURL(/authorize/, { timeout: 6000 }).catch(() => {}); ok(/authorize/.test(p.url()), who + ": back online, the next tap goes to Google"); }
    await m.ctx.close();
  }

  console.log("OAuth return");
  for (const [q, copy] of [["?error=access_denied", COPY.cancelled], ["?error=access_denied&error_code=signup_disabled", COPY.paused], ["?error_code=signup_disabled", COPY.paused], ["?error=server_error", COPY.oauthOther],
    ["?error_description=Signups%20not%20allowed%20for%20this%20instance", COPY.paused], ["?error=access_denied&error_code=access_denied", COPY.cancelled],
    ["?error=access_denied&error_code=unexpected_failure", COPY.oauthOther]]) {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    await p.goto(BASE + CALC + q);
    await p.waitForFunction(() => { const t = document.querySelector(".bm-toast.on"); return t && t.textContent; }, null, { timeout: 10000 }).catch(() => {});
    const t = await p.evaluate(() => { const x = document.querySelector(".bm-toast"); return x ? x.textContent : ""; });
    const after = await p.evaluate(() => ({ s: location.search, k: sessionStorage.getItem("bm.oauth") }));
    ok(t.startsWith(copy) && (copy !== COPY.paused || t === copy), `${q}: "${t}"`);
    ok(!/error/.test(after.s) && after.k === null, `${q}: the address bar has no error params and sessionStorage bm.oauth is cleared`);
    await m.ctx.close();
  }

  // ---------- 8. fields: attributes and boundaries ----------
  console.log("Fields");
  for (const width of [390, 1280]) {
    const m = await visit(b, { width, ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    const checkField = async (sel) => p.evaluate((s) => {
      const f = document.querySelector(s), cs = getComputedStyle(f);
      const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
      let n = f.parentElement, bg = null;
      while (n) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.9)) { bg = c; break; } n = n.parentElement; }
      bg = bg || [255, 255, 255];
      const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const a = lum(rgb(cs.borderTopColor)), bb = lum(bg);
      return { ratio: (Math.max(a, bb) + 0.05) / (Math.min(a, bb) + 0.05), w: parseFloat(cs.borderTopWidth), type: f.type, ac: f.autocomplete, im: f.inputMode };
    }, sel);
    const e = await checkField(".pf-signin input[name=email]");
    ok(e.type === "email" && e.ac === "email", `${width}: the email field has type=email and autocomplete=email`);
    ok(e.ratio >= 3 && e.w >= 1, `${width}: the email field's boundary is ${e.ratio.toFixed(2)}:1 against its container, ${e.w}px`);
    await sendCode(p, ".pf-signin", "f@example.com");
    const c = await checkField(".pf-signin input[name=code]");
    ok(c.ac === "one-time-code" && c.im === "numeric", `${width}: the code field has autocomplete=one-time-code and inputmode=numeric`);
    ok(c.ratio >= 3 && c.w >= 1, `${width}: the code field's boundary is ${c.ratio.toFixed(2)}:1, ${c.w}px`);
    await p.focus(".pf-signin input[name=code]");
    const ring = await p.evaluate(() => { const cs = getComputedStyle(document.activeElement); return { s: cs.outlineStyle, w: parseFloat(cs.outlineWidth), c: cs.outlineColor }; });
    ok(ring.s !== "none" && ring.w >= 2, `${width}: the focused code field shows a ring (${ring.w}px ${ring.c})`);
    await m.ctx.close();
  }

  // ---------- 9. analytics never sees the email or the code ----------
  // The stub analytics never autocaptures, so this records clicks the way posthog-js autocapture does: a click whose
  // target sits inside a .ph-no-capture ancestor is dropped; any other click records the target's text and the own
  // text of each ancestor. Tapping Send code, the 'sent to' line, the code field and Verify must record neither value.
  console.log("Analytics privacy");
  {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    await p.addInitScript(() => {
      window.__auto = [];
      const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
      document.addEventListener("click", (ev) => {
        const t = ev.target; if (!(t instanceof Element) || t.closest(".ph-no-capture")) return;
        const chain = []; for (let e = t.parentElement; e && e !== document.body; e = e.parentElement) chain.push(own(e));
        window.__auto.push({ text: t.textContent, chain: chain.join(" | ") });
      }, true);
    });
    await settle(p, BASE + CALC); await sleep(1500);
    await p.click("main h1");
    const before = await p.evaluate(() => window.__auto.length);
    ok(before > 0, "the autocapture recorder records an ordinary click on the page (" + before + ")");
    await openMenu(p);
    await p.click('dialog.bm-signsheet[open] [data-si="open"]');
    await sendCode(p, "dialog.bm-signsheet[open]", "private.person@example.com");
    await p.click("dialog.bm-signsheet[open] .bm-si-sent b").catch(() => {});
    await p.click("dialog.bm-signsheet[open] input[autocomplete=one-time-code]");
    m.verifyReply = [err(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }), err(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" })];
    await p.fill("dialog.bm-signsheet[open] input[autocomplete=one-time-code]", "987654");   // verifies by itself (fails: otp_expired), then Verify is clicked too
    await p.waitForFunction(() => { const e = document.querySelector("dialog.bm-signsheet[open] .bm-si-err"); return e && e.textContent.trim(); }, null, { timeout: 8000 }).catch(() => {});
    await p.click('dialog.bm-signsheet[open] [data-si="verify"]');
    await sleep(800);
    const auto = await p.evaluate(() => JSON.stringify(window.__auto));
    ok(!/private\.person|987654/.test(auto), "autocapture-style clicks on Send code, the 'sent to' line, the code field and Verify record neither the email nor the code (" + auto.length + " bytes)");
    const ph = await p.evaluate(() => JSON.stringify(window.__ph || []));
    ok(!/private\.person|987654/.test(ph), "no analytics call carries the email or the code (" + ph.length + " bytes captured)");
    ok(await p.evaluate(() => [...document.querySelectorAll(".bm-signin")].every((x) => x.classList.contains("ph-no-capture")) && document.querySelector(".bm-acct").classList.contains("ph-no-capture")), "every sign-in root has the ph-no-capture class");
    await m.ctx.close();
  }

  // ---------- 11. step 2 everywhere: field boundaries over page rules (body.clean, .tracker), 48px boxes ----------
  console.log("Step 2 on every surface");
  const SURF = [
    ["footer sign-in sheet", CALC, "dialog.bm-signsheet[open]", "dialog.bm-signsheet[open] .bm-signin", openMenu],
    ["calculator save sheet", CALC, "dialog.mb-sheet[open]", "dialog.mb-sheet[open] .bm-signin", calcAndSave],
    ["/profile/ panel", "/profile/", ".pf-signin", ".pf-signin .bm-signin", (p) => p.waitForSelector(".pf-signin .bm-signin input[type=email]", { timeout: 15000 })],
    ["tracker box", "/trending-weight-tracker/", ".wt-inapp", ".wt-inapp .bm-signin", (p) => p.waitForSelector(".wt-inapp .bm-signin input[type=email]", { timeout: 15000 })],
  ];
  for (const width of [360, 390, 1280]) for (const [name, url, scope, tscope, open] of SURF) {
    const m = await visit(b, { width, height: width > 500 ? 900 : 844, ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + url); await open(p); await sleep(300);
    const edge = (f) => f ? `${f.ratio.toFixed(2)}:1, ${f.w}px, ${f.bw.toFixed(0)}x${f.bh.toFixed(0)}` : "missing";
    if (width !== 360) {
      const e = await fieldEdge(p, tscope + " input[name=email]");
      ok(e && e.ratio >= 3 && e.w >= 1 && e.bh >= 47.5, `${width} ${name}: the email field's boundary is at least 3:1 and 1px, 48px tall (${edge(e)})`);
    }
    const sent = await sendCode(p, scope, "edge-" + width + "@example.com");
    ok(sent, `${width} ${name}: Send code reaches step 2`);
    if (!sent) { await m.ctx.close(); continue; }
    await sleep(300);
    if (width !== 360) {
      const c = await fieldEdge(p, tscope + " input[name=code]");
      ok(c && c.ratio >= 3 && c.w >= 1, `${width} ${name}: the code field's boundary is at least 3:1 and 1px (${edge(c)})`);
    }
    {
      const t = await targets48(p, tscope);
      ok(t.boxes.length >= 4 && !t.small.length, `${width} ${name}: every control at step 2 (${t.boxes.length}) has a 48x48 hit box` + (t.small.length ? " (small: " + t.small.join("; ") + ")" : ""));
      ok(!t.overlaps.length, `${width} ${name}: no two hit boxes at step 2 overlap` + (t.overlaps.length ? " (" + t.overlaps.map((x) => x.join(" / ")).join("; ") + ")" : ""));
    }
    ok(!m.errors.length, `${width} ${name}: no page errors ` + m.errors.join("; "));
    await m.ctx.close();
  }

  // ---------- 12. a code sent from the menu, then Save: closing the sheet at step 2 keeps the row ----------
  console.log("Step 2 from the menu, then the save sheet");
  {
    const m = await visit(b, { ua: UA.instagram }); const p = m.page;
    await settle(p, BASE + CALC); await openMenu(p);
    ok(await sendCode(p, "dialog.bm-signsheet[open]", "menu-first@example.com"), "a code sent from the footer's sign-in sheet (step 2)");
    await p.keyboard.press("Escape"); await sleep(900);
    await calcAndSave(p);
    ok(!!(await p.$("dialog.mb-sheet[open] input[autocomplete=one-time-code]")), "the save sheet opens at step 2");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog.mb-sheet[open]"), null, { timeout: 5000 }).catch(() => {}); await sleep(300);
    ok((await queueLen(p)) === 1 && /Finish signing in to save this result\./.test(await cardText(p)), "Escape keeps the row in bm.saveQueue and the card reads 'Finish signing in to save this result.' (" + (await queueLen(p)) + ", " + (await cardText(p)) + ")");
    ok(m.db.saved_results.length === 0, "nothing was uploaded without a verified code");
    await m.ctx.close();
  }

  // ---------- 13. the tracker: 'Sign in to keep it' opens the sign-in sheet; no Google-only wording ----------
  console.log("Tracker sign-in entry points");
  const ymd = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const seedLocal = (p) => p.addInitScript((rows) => { if (!sessionStorage.getItem("t.seeded")) { localStorage.setItem("bm.weighins", JSON.stringify(rows)); sessionStorage.setItem("t.seeded", "1"); } },
    [3, 2, 1].map((d) => ({ date: ymd(d), weight: 180 + d / 10, unit: "lb" })));
  {
    const m = await visit(b, { width: 1280, height: 900, ua: UA.chrome }); const p = m.page;
    const away = []; p.on("request", (r) => { if (/\/auth\/v1\/authorize|accounts\.google\.com/.test(r.url())) away.push(r.url()); });
    await seedLocal(p);
    await settle(p, BASE + "/trending-weight-tracker/", ".wt-where [data-act=signin]");
    ok(/Sign in to keep it/.test(await p.textContent(".wt-where [data-act=signin]")), "signed out with local weigh-ins: the 'Sign in to keep it' link shows");
    await p.click(".wt-where [data-act=signin]");
    await p.waitForSelector("dialog.mb-sheet[open] .bm-signin", { timeout: 5000 }).catch(() => {});
    await sleep(1200);
    const sheet = await p.$("dialog.mb-sheet[open] .bm-signin");
    ok(!!sheet && await googleShown(p, "dialog.mb-sheet[open]") && /Continue with email/i.test(await p.textContent("dialog.mb-sheet[open]")), "tapping it opens the sign-in sheet with Google and 'Continue with email'");
    ok(!away.length && new URL(p.url()).pathname === "/trending-weight-tracker/", "and nothing goes to Google until the person picks it (" + away.join(", ") + ")");
    ok(!m.errors.length, "tracker: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    const m = await visit(b, { width: 390, ua: UA.chrome }); const p = m.page;
    await settle(p, BASE + "/trending-weight-tracker/", "[data-act=start]"); await sleep(500);
    const note = await p.evaluate(() => (document.querySelector(".wt-ctanote") || {}).textContent || "");
    ok(note === "Free \u00b7 Sign in to keep it on every device", "the landing's note under 'Start tracking free' names no sign-in method (" + note + ")");
    await m.ctx.close();
  }
  for (const local of [false, true]) {
    const m = await visit(b, { width: 390, ua: UA.instagram }); const p = m.page;
    if (local) await seedLocal(p);
    await settle(p, BASE + "/trending-weight-tracker/", ".wt-inapp .bm-signin"); await sleep(500);
    const txt = await p.evaluate(() => document.body.innerText);
    ok(!/Sign in with Google/i.test(txt), `Instagram on the tracker (${local ? "local weigh-ins" : "landing"}): no 'Sign in with Google' text anywhere`);
    await m.ctx.close();
  }

  // ---------- 14. an OAuth error left by a page that never ran sign-in is not shown later ----------
  console.log("Stale OAuth returns");
  {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    await p.goto(BASE + "/lab/daylight/?error=server_error"); await sleep(1500);
    await settle(p, BASE + CALC);
    const t = await toastAfter(p, 2500);
    ok(!t, "an error return on a page without sign-in (/lab/) shows no toast on the next calculator (" + t + ")");
    ok((await p.evaluate(() => sessionStorage.getItem("bm.oauth"))) === null, "and sessionStorage bm.oauth is gone");
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    await settle(p, BASE + CALC);
    await p.evaluate(() => sessionStorage.setItem("bm.oauth", JSON.stringify({ code: null, error: "server_error", error_code: null, error_description: null, t: Date.now() - 11 * 60 * 1000 })));
    await p.reload(); await sleep(400);
    const t = await toastAfter(p, 2500);
    ok(!t, "a bm.oauth error older than 10 minutes is dropped, not shown (" + t + ")");
    ok((await p.evaluate(() => sessionStorage.getItem("bm.oauth"))) === null, "and removed from sessionStorage");
    await m.ctx.close();
  }

  // ---------- 15. the sign-in component with its email form (assets/js/signin.js) is fetched only where a sign-in component mounts; a failed load says so ----------
  console.log("Email form: loaded only where sign-in is drawn");
  {
    const m = await member(b, { width: 390, seed: "established" }); const p = m.page;
    const got = []; p.on("request", (r) => { if (/\/assets\/js\/signin\.js/.test(r.url())) got.push(r.url()); });
    for (const u of [CALC, "/profile/", "/trending-weight-tracker/"]) { await p.goto(BASE + u); await sleep(2500); }
    ok(got.length === 0 && await p.evaluate(() => !!window.BMAuth.user() && !window.BMSignIn && !document.querySelector(".bm-signin")), "signed in: a calculator, /profile/ and the tracker draw no sign-in and never request signin.js (" + got.length + ")");
    await m.ctx.close();
  }
  {
    const m = await visit(b, { ua: UA.chrome }); const p = m.page;
    const got = []; p.on("request", (r) => { if (/\/assets\/js\/signin\.js/.test(r.url())) got.push(r.url()); });
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin"); await sleep(600);
    ok(got.length === 1 && await p.evaluate(() => document.querySelectorAll(".bm-signin").length === 1 && !!document.querySelector(".bm-acct-foot .bm-acct-btn") && !document.querySelector(".bm-si-input")), "signed out: the footer's button and the /profile/ panel (form closed) fetch signin.js once between them (" + got.length + ")");
    await p.click('.pf-signin [data-si="open"]');
    ok(!!(await p.$(".pf-signin input[type=email]")) && await p.evaluate(() => document.activeElement && document.activeElement.matches(".pf-signin input[type=email]")) && got.length === 1, "'Continue with email' then shows the email field at once, focused, with no second request (" + got.length + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  for (const who of ["chrome", "instagram"]) {
    const m = await visit(b, { ua: UA[who] }); const p = m.page;
    await p.addInitScript(() => { window.__rep = []; window.BMReport = (area, d) => window.__rep.push({ area, d }); });
    let n = 0; await p.route("**/assets/js/signin.js*", (r) => { n++; return r.abort("internetdisconnected"); });
    await settle(p, BASE + "/profile/", ".pf-signin .bm-signin");
    if (who === "chrome") await p.click('.pf-signin [data-si="open"]');
    await p.waitForFunction(() => { const e = document.querySelector(".pf-signin .bm-si-err"); return e && e.textContent.trim(); }, null, { timeout: 8000 }).catch(() => {});
    const shown = await p.evaluate(() => { const e = document.querySelector(".pf-signin .bm-si-err"); return e ? e.textContent.trim() : ""; });
    ok(shown === "Couldn\u2019t reach Bodymath. Check your connection and try again.", `${who}: signin.js failing to load shows the network line in the form ("${shown}")`);
    const reps = await p.evaluate(() => window.__rep.filter((r) => r.area === "signin"));
    ok(reps.length === 1 && reps[0].d.stage === "load" && reps[0].d.status === 0 && !/@/.test(JSON.stringify(reps)), `${who}: one signin report, stage load, status 0 (` + JSON.stringify(reps) + ")");
    ok(!m.errors.length, `${who}: no page errors ` + m.errors.join("; "));
    if (who === "chrome") {
      await p.unroute("**/assets/js/signin.js*");
      await p.click('.pf-signin [data-si="open"]'); await sleep(300);   // closes the form
      await p.click('.pf-signin [data-si="open"]');                      // opens it again: retried
      await p.waitForSelector(".pf-signin input[type=email]", { timeout: 8000 }).catch(() => {});
      ok(!!(await p.$(".pf-signin input[type=email]")) && n === 2, "chrome: opening the form again retries the load and the email field appears (" + n + " failed tries: on mount, on the first open)");
    }
    await m.ctx.close();
  }

  // ---------- 10. axe on the save sheet at step 2 ----------
  console.log("axe");
  for (const width of [390, 1280]) {
    const m = await visit(b, { width, height: width > 500 ? 900 : 844, ua: UA.chrome }); const p = m.page;
    await settle(p, BASE + CALC); await calcAndSave(p);
    await p.click('dialog.mb-sheet[open] [data-si="open"]');
    let v = await axe(p, ["dialog[open]"]);
    ok(!v.length, `${width}: axe inside the open save sheet (step 1): 0 violations ` + JSON.stringify(v));
    await sendCode(p, "dialog.mb-sheet[open]", "axe@example.com");
    v = await axe(p, ["dialog[open]", ".bm-signin"]);
    ok(!v.length, `${width}: axe inside dialog[open] and .bm-signin at step 2: 0 violations ` + JSON.stringify(v));
    await m.ctx.close();
  }

  PT.stale("sign-in hit boxes");
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });
