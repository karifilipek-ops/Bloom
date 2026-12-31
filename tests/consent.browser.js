// Health-data consent on the client (assets/js/auth.js, C29): the health sheet, the queue kept on "Not now", the
// automatic retry after "I agree", one sheet for concurrent callers, focus and Escape, and a re-ask after a policy
// version change. The members stand-in runs with consent: false, so like the database's consent trigger it answers
// consent_required to health-table writes while the account has no health_consents row.
// Synthetic data only; never contacts a real project. Needs the site served on BASE. Run: node tests/consent.browser.js
const { chromium } = require("playwright");
const { member, standIn, SEEDS, day, weights, POLICY_VERSION } = require("./members-harness");
const F = require("./fake-supabase.js"), { devices } = require("playwright");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHEET = "dialog[data-health-sheet][open]";
const DECLINED = "Saving to your account needs your OK to store health info.";   // the X6 line after "Not now"
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll(".bm-toast")].map((t) => t.textContent).join(" | "));
const TEXT = "Bodymath stores the results, weigh-ins, measurements and habits you save so these tools can work. This is health information. Only you can see it. We never sell it or use it for ads. You can download or delete it any time in Settings.";
const noProfile = () => ({ profiles: [], saved_results: [], weight_log: [] });
const queued = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("bm.saveQueue") || "[]"));
const writes = (m, table) => m.log.filter((x) => x.path === "/rest/v1/" + table && x.m !== "GET" && x.m !== "HEAD");
const inSheet = (p) => p.evaluate((sel) => { const d = document.querySelector(sel), a = document.activeElement; return !!(d && a && d.contains(a)); }, SHEET);
async function tdeeResult(p, m) {
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1500);
  await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1400);
}

(async () => {
  const b = await chromium.launch();

  console.log("1. Calculator save: the first save asks; Not now keeps it queued; I agree saves it");
  {
    const m = await member(b, { consent: false, seed: noProfile }); const p = m.page;
    await tdeeResult(p, m);
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    ok(await p.locator(SHEET).count() === 1, "the first Save result opens the health sheet");
    const sh = await p.evaluate((sel) => { const d = document.querySelector(sel); return { h: d.querySelector("h2").textContent, body: d.querySelector("#bm-hc-text").textContent,
      buttons: [...d.querySelectorAll("[data-hc]")].filter((x) => x.tagName === "BUTTON").map((x) => x.textContent.trim()), href: (d.querySelector("a.mb-link") || {}).getAttribute && d.querySelector("a.mb-link").getAttribute("href"),
      link: (d.querySelector("a.mb-link") || {}).textContent, modal: d.matches(":modal") }; }, SHEET);
    ok(sh.h === "Your health info" && sh.body === TEXT, "the sheet has the health text (" + sh.h + ")");
    const minAge = await p.evaluate(() => window.BMLegal.MIN_AGE);   // the account age is confirmed by the agree button itself (2026-12-23)
    ok(minAge === 16 && sh.buttons[0] === "I\u2019m " + minAge + "+ and I agree" && !/or older|\d+\+/.test(sh.body), "the account age (BMLegal.MIN_AGE " + minAge + ") is confirmed by tapping the agree button, not in the body text");
    ok(sh.buttons.join("|") === "I\u2019m " + minAge + "+ and I agree|Not now" && sh.link === "Health data policy" && sh.href === "/consumer-health-data/" && sh.modal, "buttons 'I'm " + minAge + "+ and I agree' (the age, from BMLegal.MIN_AGE) and Not now, link Health data policy to /consumer-health-data/, modal");
    const tall = await p.evaluate((sel) => [...document.querySelectorAll(sel + " button, " + sel + " a[href]")].filter((e) => !e.closest(".mb-sheethead")).map((e) => Math.round(e.getBoundingClientRect().height)), SHEET);
    ok(tall.length === 3 && tall.every((h) => h >= 48), "I agree, Not now and the policy link are at least 48px tall (" + tall.join(", ") + ")");
    const q0 = await queued(p);
    ok(q0.length === 1 && q0[0].calculator === "tdee", "while the sheet is open, the result is queued on this device");
    // focus stays inside the sheet, both ways
    let inside = true;
    for (let i = 0; i < 6; i++) { await p.keyboard.press("Tab"); inside = inside && await inSheet(p); }
    for (let i = 0; i < 6; i++) { await p.keyboard.press("Shift+Tab"); inside = inside && await inSheet(p); }
    ok(inside, "Tab and Shift+Tab never leave the sheet");
    await p.keyboard.press("Escape"); await sleep(1100);
    ok(await p.locator(SHEET).count() === 0, "Escape closes the sheet (Not now)");
    ok(!m.db.health_consents.length && !m.db.saved_results.length && !m.db.profiles.length && !writes(m, "health_consents").length, "Not now: nothing written (no consent, no saved result, no profile)");
    const q1 = await queued(p);
    ok(q1.length === 1 && q1[0].client_id === q0[0].client_id, "Not now: the result stays queued on this device");
    const card = (await p.textContent(".bm-save")).replace(/\s+/g, " ");
    ok(/Kept on this device/.test(card) && /needs your OK to store health info/.test(card), "the card says saving to the account needs consent (" + card.trim() + ")");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.matches(".bm-save [data-act=save]")), "focus returns to the Save button");
    // Save again: asks again; I agree writes the consent, then the queued save goes through by itself
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    ok(await p.locator(SHEET).count() === 1, "tapping Save again asks again");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1600);
    ok(m.db.health_consents.length === 1 && m.db.health_consents[0].version === POLICY_VERSION && m.db.health_consents[0].user_id === m.db.health_consents[0].user_id && !!m.db.health_consents[0].consented_at,
      "I agree: one health_consents row with the policy version " + POLICY_VERSION);
    ok(!m.db.profiles.length && !writes(m, "profiles").length, "I agree: no profiles row and no profiles write");
    ok(m.db.saved_results.length === 1 && m.db.saved_results[0].client_id === q0[0].client_id, "the queued save went through after agreeing (" + m.db.saved_results.length + ")");
    ok(!(await queued(p)).length && /saved/i.test(await p.textContent(".bm-save")), "the queue is empty and the card says saved");
    // the next save in this page doesn't ask again
    await p.fill("#weight", "194"); await p.click("#form button[type=submit]"); await sleep(1400);
    await p.click(".bm-save [data-act=save]"); await sleep(1400);
    ok(await p.locator(SHEET).count() === 0 && m.db.saved_results.length === 2, "with consent given, the next save doesn't ask");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("2. Signing in to save: the upload on the way back asks first and loses nothing");
  {
    const m = await member(b, { consent: false, signedIn: false, seed: noProfile }); const p = m.page;
    await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await tdeeResult(p, m);
    await p.click(".bm-save [data-act=save]"); await sleep(1100);
    await p.click("dialog.mb-sheet[open] .bm-google"); await sleep(3500);
    ok(await p.locator(SHEET).count() === 1, "back from sign-in, the health sheet asks before the queued result is uploaded");
    ok(!m.db.saved_results.length && (await queued(p)).length === 1, "nothing uploaded yet; the result is queued");
    await p.click(SHEET + " [data-hc=later]"); await sleep(1100);
    ok(!m.db.saved_results.length && !m.db.health_consents.length && (await queued(p)).length === 1, "Not now: still queued, nothing written");
    await p.reload(); await sleep(2500);
    ok(await p.locator(SHEET).count() === 0 && (await queued(p)).length === 1, "after Not now, a reload in this tab doesn't ask again by itself, and the queue is kept");
    await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1400);
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    ok(await p.locator(SHEET).count() === 1, "a new tap on Save asks");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1800);
    ok(m.db.health_consents.length === 1 && m.db.saved_results.length === 2 && !(await queued(p)).length, "I agree: both the earlier queued result and this one are saved (" + m.db.saved_results.length + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("3. Weight save: the first weigh-in asks; Not now keeps the entry; I agree saves it");
  {
    const m = await member(b, { consent: false, seed: "empty" }); const p = m.page;
    const profiles0 = JSON.stringify(m.db.profiles);
    await p.goto(m.BASE + "/profile/"); await sleep(2400);
    await p.locator("#mb-wcard [data-act=log]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(700);
    await p.fill("dialog.mb-sheet[open] input[name=w]", "207.8");
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1000);
    ok(await p.locator(SHEET).count() === 1, "the first weigh-in opens the health sheet");
    await p.click(SHEET + " [data-hc=later]"); await sleep(1200);
    ok(!m.db.weight_log.length && !m.db.health_consents.length && JSON.stringify(m.db.profiles) === profiles0, "Not now: nothing written");
    const kept = await p.evaluate(() => { const f = document.querySelector("dialog.mb-sheet[open] form"); return f ? f.querySelector("input[name=w]").value : null; });
    ok(kept === "207.8", "the weigh-in sheet stays open with the entry (" + kept + ")");
    ok((await toastText(p)).includes(DECLINED), "the toast says: " + DECLINED);
    // it was drawn behind the weigh-in sheet, which is modal: nobody saw it (Dec 2026)
    const over = () => p.evaluate(() => { const e = document.querySelector(".bm-toast"), r = e.getBoundingClientRect(), d = document.querySelector("dialog[open]"); e.style.pointerEvents = "auto"; const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); e.style.pointerEvents = ""; return [e.classList.contains("on"), top === e, !d || d.contains(e), r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight].join(); });
    ok(await over() === "true,true,true,true", "in front of the open sheet, whole, and part of it, so it is read out (" + await over() + ")");
    await p.evaluate(() => { BMAuth.toast("One more."); }); await p.click("dialog.mb-sheet[open] [data-mb=close]"); await sleep(1000); ok(await over() === "true,true,true,true" && !(await p.$("dialog[open]")), "the sheet closed: it is still there, on the page (" + await over() + ")");
    await p.locator("#mb-wcard [data-act=log]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(700); await p.fill("dialog.mb-sheet[open] input[name=w]", "207.8");
    const err3 = await p.evaluate(() => { const e = document.querySelector("dialog.mb-sheet[open] .mb-err"); return e && !e.hidden ? e.textContent : ""; });
    ok(!err3 && !/connection/i.test(await p.innerText("dialog.mb-sheet[open]")), "no generic 'check your connection' error in the sheet (" + err3 + ")");
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1000);
    ok(await p.locator(SHEET).count() === 1, "saving again asks again");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1600);
    ok(m.db.health_consents.length === 1 && m.db.health_consents[0].version === POLICY_VERSION, "I agree: one health_consents row (" + POLICY_VERSION + ")");
    ok(m.db.weight_log.length === 1 && +m.db.weight_log[0].weight === 207.8 && m.db.weight_log[0].logged_on === day(0), "the weigh-in went through after agreeing");
    const pw = writes(m, "profiles").map((x) => x.body || "");
    ok(pw.every((x) => !/consent|version/.test(x)) && m.db.profiles.length === 1 && !("version" in m.db.profiles[0]), "consent went to health_consents, never through profiles (" + pw.join(" ") + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("4. Weigh-ins kept on this device -> the account: asks first and loses nothing");
  {
    const local = [{ date: day(3), weight: 210, unit: "lb", note: "from this device", tags: [], edited: new Date().toISOString() }];
    const m = await member(b, { consent: false, seed: "empty", local }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await p.click("[data-act=local-add]"); await sleep(1000);
    ok(await p.locator(SHEET).count() === 1, "Add to my account opens the health sheet first");
    await p.click(SHEET + " [data-hc=later]"); await sleep(1500);
    const still = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.weighins") || "[]").length);
    ok(!m.db.weight_log.length && !m.db.health_consents.length && still === 1, "Not now: nothing uploaded, the weigh-in stays on this device");
    await p.reload(); await sleep(2600);
    await p.click("[data-act=local-add]"); await sleep(1000);
    ok(await p.locator(SHEET).count() === 1, "Add to my account again asks again");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(2000);
    ok(m.db.health_consents.length === 1 && m.db.weight_log.length === 1 && m.db.weight_log[0].logged_on === day(3), "I agree: consent recorded, then the weigh-in uploaded once");
    ok(!(await p.evaluate(() => localStorage.getItem("bm.weighins"))), "the device copy is cleared only after the upload");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("5. One sheet for callers at the same time; the write failing keeps the sheet open");
  {
    const m = await member(b, { consent: false, seed: noProfile, fail: { "health_consents:POST": 1 } }); const p = m.page;
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2000);
    await p.evaluate(() => { window.__hc = Promise.all([BMAuth.healthConsent(), BMAuth.healthConsent(), BMAuth.healthConsent()]); });
    await sleep(900);
    ok(await p.locator("dialog[data-health-sheet]").count() === 1, "three callers at once: one sheet");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(800);
    ok(await p.locator(SHEET).count() === 1 && /Couldn.t save that just now/.test(await p.textContent(SHEET + " .mb-err")) && !m.db.health_consents.length, "the write failed: the sheet stays open and says so");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1200);
    const res = await p.evaluate(() => window.__hc);
    ok(res.join() === "true,true,true", "every caller gets the answer (" + res.join() + ")");
    ok(m.db.health_consents.length === 1 && writes(m, "health_consents").length === 2, "one row (one failed and one good write)");
    ok(await p.evaluate(() => BMAuth.hasHealthConsent()) === true, "hasHealthConsent() is true after agreeing");
    // withdraw deletes the row; the next health write asks again
    await p.evaluate(() => BMAuth.withdrawHealthConsent());
    ok(!m.db.health_consents.length && await p.evaluate(() => BMAuth.hasHealthConsent()) === false, "withdrawHealthConsent() deletes the row");
    // after Not now, consentRetry rejects with a consent error flagged consentDeclined (no generic error copy)
    await p.evaluate(() => { window.__cr = BMAuth.consentRetry(() => Promise.resolve("ran")).then((v) => ({ v }), (e) => ({ declined: e.consentDeclined, msg: e.message, hint: e.hint, consent: BMAuth.isConsentError(e) })); });
    await sleep(900); await p.click(SHEET + " [data-hc=later]"); await sleep(600);
    const cr = await p.evaluate(() => window.__cr);
    ok(cr.declined === true && cr.consent === true && cr.msg === "consent_required" && cr.hint === "consent_required" && cr.v === undefined,
      "Not now: consentRetry rejects with a consent error flagged consentDeclined (" + JSON.stringify(cr) + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("6. Policy version: an older record asks again; a current one doesn't");
  {
    const seed = () => ({ profiles: [], saved_results: [], weight_log: [], health_consents: [{ id: "hc-old", user_id: "U", version: "2026-12-a", consented_at: "2026-12-01T00:00:00Z" }] });
    const m = await member(b, { seed }); const p = m.page;
    await tdeeResult(p, m);
    ok(await p.evaluate(() => BMAuth.hasHealthConsent()) === false, "a record with another version is not current consent");
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    ok(await p.locator(SHEET).count() === 1 && !m.db.saved_results.length, "the save asks again before writing");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1600);
    ok(m.db.health_consents.length === 1 && m.db.health_consents[0].version === POLICY_VERSION && m.db.saved_results.length === 1, "I agree: the record moves to " + POLICY_VERSION + " (still one row) and the save goes through");
    await m.ctx.close();
    const m2 = await member(b, { seed: noProfile }); const p2 = m2.page;   // the default stand-in: consent at the current version
    await tdeeResult(p2, m2);
    await p2.click(".bm-save [data-act=save]"); await sleep(1400);
    ok(await p2.locator(SHEET).count() === 0 && m2.db.saved_results.length === 1 && !writes(m2, "health_consents").length, "current consent: no sheet, saved, no consent write");
    await m2.ctx.close();
  }


  console.log("7. The database still says no (consent withdrawn elsewhere): Not now keeps every queued result");
  {
    const seed = () => ({ profiles: [], saved_results: [], weight_log: [], health_consents: [{ id: "hc1", user_id: "U", version: POLICY_VERSION, consented_at: "2026-12-01T00:00:00Z" }] });
    const m = await member(b, { consent: false, seed }); const p = m.page;
    await tdeeResult(p, m);
    await p.click(".bm-save [data-act=save]"); await sleep(1400);
    ok(await p.locator(SHEET).count() === 0 && m.db.saved_results.length === 1, "with a consent record, the first save goes straight through");
    m.db.health_consents = [];                            // withdrawn on another device: the page still thinks it has consent
    const extra = await p.evaluate(() => {
      const row = { client_id: "extra-" + Date.now(), calculator: "tdee", inputs: { weight: "180" }, results: {}, calculated_at: new Date().toISOString(), owner: BMAuth.user().id };
      localStorage.setItem("bm.saveQueue", JSON.stringify(JSON.parse(localStorage.getItem("bm.saveQueue") || "[]").concat([row])));
      return row.client_id;
    });
    await p.fill("#weight", "195"); await p.click("#form button[type=submit]"); await sleep(1400);
    await p.click(".bm-save [data-act=save]"); await sleep(1200);
    ok(await p.locator(SHEET).count() === 1, "the database answers consent_required: the health sheet asks");
    const q0 = await queued(p);
    await p.click(SHEET + " [data-hc=later]"); await sleep(1200);
    const q1 = await queued(p);
    ok(q1.length === 2 && q1.some((x) => x.client_id === extra) && q1.some((x) => x.client_id !== extra && x.calculator === "tdee"),
      "Not now: both the extra queued item and the new save stay queued (" + q1.map((x) => x.client_id).join(", ") + "; asking: " + q0.length + ")");
    ok(m.db.saved_results.length === 1 && !m.db.health_consents.length, "nothing new written");
    ok(/Kept on this device/.test(await p.textContent(".bm-save")), "the card says it's kept on this device");
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1800);
    ok(m.db.saved_results.length === 3 && !(await queued(p)).length, "I agree: both queued results go through (" + m.db.saved_results.length + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("8. Weight goal: the save asks; Not now writes nothing and shows only the consent line; I agree saves it");
  {
    const seed = () => Object.assign(SEEDS.empty(), { weight_log: weights(40, 207.9, 205.0, true) });
    const m = await member(b, { consent: false, seed }); const p = m.page;
    const goal0 = JSON.stringify(m.db.profiles.map((x) => [x.weight_goal, x.goal_mode, x.goal_start]));
    await p.goto(m.BASE + "/trending-weight-tracker/?view=goal"); await sleep(2600);
    await p.fill("#wt-target", "195"); await p.click("form[data-form=goal] button[type=submit]"); await sleep(1000);
    ok(await p.locator(SHEET).count() === 1, "saving a weight goal opens the health sheet");
    await p.click(SHEET + " [data-hc=later]"); await sleep(1200);
    ok(JSON.stringify(m.db.profiles.map((x) => [x.weight_goal, x.goal_mode, x.goal_start])) === goal0 && !m.db.health_consents.length, "Not now: no goal written, no consent");
    const gerr = await p.evaluate(() => { const e = document.querySelector("form[data-form=goal] .pf-err"); return e && !e.hidden ? e.textContent : ""; });
    ok(!gerr && (await toastText(p)).includes(DECLINED) && !/Couldn.t save/.test(await toastText(p)), "only the consent line shows, no generic error (" + gerr + ")");
    ok(await p.locator("#wt-target").count() === 1 && (await p.inputValue("#wt-target")) === "195", "the goal form stays open with the target");
    await p.click("form[data-form=goal] button[type=submit]"); await sleep(1000);
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1600);
    ok(m.db.health_consents.length === 1 && +m.db.profiles[0].weight_goal === 195 && m.db.profiles[0].goal_mode === "lose", "I agree: consent recorded, then the goal saved (" + m.db.profiles[0].weight_goal + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("9. Measurements (test database): the save asks; Not now keeps what was typed; I agree saves it");
  {
    const STG = "https://stagingtestref.supabase.co", UID = "11111111-2222-3333-4444-555555555555";
    const db = F.makeDb({ consent: false, tables: { profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] } });
    const ctx = await b.newContext(Object.assign({}, devices["iPhone 13"], { reducedMotion: "reduce" }));
    await F.install(ctx, STG, db, UID);
    await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: `window.BM_HABITS_ENV={"enabled":true,"supabaseUrl":"${STG}","supabaseKey":"k"};` }));
    await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.addInitScript((sess) => {
      window.__BM_ANALYTICS_TEST = true;
      if (!sessionStorage.getItem("seeded")) { localStorage.setItem("sb-stagingtestref-auth-token", JSON.stringify(sess)); sessionStorage.setItem("seeded", "1"); }
      localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true }));
    }, F.session(UID, "t@example.com"));
    const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    const base = process.env.BASE || "http://localhost:8765";
    await p.goto(base + "/profile/?open=measurements"); await sleep(3000);
    const open = await p.isVisible("dialog.ms-sheet[open]");
    ok(open, "the measurements sheet opens on the test database");
    if (open) {
      await p.fill("#ms-in-waist", "34"); await p.click(".ms-save"); await sleep(1000);
      ok(await p.locator(SHEET).count() === 1, "saving a measurement opens the health sheet");
      await p.click(SHEET + " [data-hc=later]"); await sleep(1200);
      const merr = await p.evaluate(() => { const e = document.querySelector(".ms-sheet .pf-err"); return e ? e.textContent : ""; });
      ok(!db.tables.body_measurements.length && !db.tables.health_consents.length && !merr, "Not now: nothing written, no generic error in the sheet (" + merr + ")");
      ok((await p.inputValue("#ms-in-waist")) === "34", "what was typed stays");
      await p.click(".ms-save"); await sleep(1000);
      await p.click(SHEET + " [data-hc=agree]"); await sleep(1600);
      ok(db.tables.health_consents.length === 1 && db.tables.health_consents[0].version === POLICY_VERSION && db.tables.body_measurements.length === 1 && +db.tables.body_measurements[0].value === 34,
        "I agree: consent recorded, then the measurement saved");
    }
    ok(!errors.length, "no page errors " + errors.join("; "));
    await ctx.close();
  }

  console.log("10. The stand-ins follow the database's consent rule");
  {
    const H = (tok) => ({ authorization: "Bearer " + tok, "content-type": "application/json", prefer: "resolution=ignore-duplicates,return=minimal" });
    const sb = standIn({ consent: false, seed: () => Object.assign(SEEDS.empty(), { saved_results: [{ id: "s1", user_id: "U", calculator: "tdee", client_id: "c-1", inputs: {}, results: {} }], weight_log: weights(3, 200, 199, false) }) });
    const tok = sb.session.access_token, url = (q) => "https://bmreview.supabase.co/rest/v1/" + q;
    const r1 = await sb.handle({ method: "POST", url: url("saved_results?on_conflict=user_id,client_id"), headers: H(tok), body: JSON.stringify([{ calculator: "tdee", client_id: "c-1" }]) });
    const r2 = await sb.handle({ method: "POST", url: url("saved_results?on_conflict=user_id,client_id"), headers: H(tok), body: JSON.stringify([{ calculator: "tdee", client_id: "c-2" }]) });
    ok(r1.status < 300 && /consent_required/.test(r2.body), "members stand-in: a saved_results retry of a stored client_id passes; a new one is refused (" + r1.status + ", " + r2.status + ")");
    const r3 = await sb.handle({ method: "POST", url: url("profiles?on_conflict=user_id"), headers: Object.assign(H(tok), { prefer: "resolution=merge-duplicates" }), body: JSON.stringify({ display_name: "Al", weight_goal_unit: "lb", weight_goal: null }) });
    const r4 = await sb.handle({ method: "POST", url: url("profiles?on_conflict=user_id"), headers: Object.assign(H(tok), { prefer: "resolution=merge-duplicates" }), body: JSON.stringify({ goal_mode: "lose" }) });
    ok(r3.status < 300 && /consent_required/.test(r4.body), "members stand-in: a profile body with unchanged goal values passes; a new goal value is refused (" + r3.status + ", " + r4.status + ")");
    const r5 = await sb.handle({ method: "PATCH", url: url("weight_log?logged_on=eq." + day(1)), headers: H(tok), body: JSON.stringify({ weight: 150 }) });
    ok(/consent_required/.test(r5.body), "members stand-in: editing a weigh-in (PATCH) without consent is refused (" + r5.status + ")");
    const UID = "11111111-2222-3333-4444-555555555555", fdb = F.makeDb({ consent: false, tables: { saved_results: [{ id: "s1", user_id: UID, calculator: "tdee", client_id: "c-1" }], profiles: [{ user_id: UID, weight_goal_unit: "lb" }], weight_log: [{ id: "w1", user_id: UID, logged_on: day(1), weight: 200, unit: "lb" }] } });
    const fh = (method, q, body, prefer) => F.handle(fdb, UID, { method, url: "https://stagingtestref.supabase.co/rest/v1/" + q, headers: { "content-type": "application/json", prefer: prefer || "resolution=ignore-duplicates" }, body: JSON.stringify(body) });
    const f1 = await fh("POST", "saved_results?on_conflict=user_id,client_id", [{ calculator: "tdee", client_id: "c-1" }]), f2 = await fh("POST", "saved_results?on_conflict=user_id,client_id", [{ calculator: "tdee", client_id: "c-2" }]);
    const f3 = await fh("POST", "profiles?on_conflict=user_id", { weight_goal_unit: "lb", display_name: "T" }, "resolution=merge-duplicates"), f4 = await fh("POST", "profiles?on_conflict=user_id", { milestone_step: 2 }, "resolution=merge-duplicates");
    const f5 = await fh("PATCH", "weight_log?logged_on=eq." + day(1), { weight: 150 });
    ok(f1.status < 300 && /consent_required/.test(f2.body) && f3.status < 300 && /consent_required/.test(f4.body) && /consent_required/.test(f5.body),
      "fake-supabase: the same rule (retry passes, new result refused, unchanged goal passes, new goal value refused, PATCH refused: " + [f1, f2, f3, f4, f5].map((x) => x.status).join(", ") + ")");
  }

  console.log("11. Agreed but still refused: reported, not treated as Not now; a failed consent write is reported");
  {
    const m = await member(b, { consent: false, seed: noProfile, fail: { "health_consents:POST": 1 } }); const p = m.page;
    const got = [];
    await m.ctx.route("**/api/monitor/report", (route) => {
      let body = null; try { body = JSON.parse(route.request().postData() || "null"); } catch (e) {}
      got.push(body); return route.fulfill({ status: 204, body: "" });
    });
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2000);
    const refused = { error: { code: "P0001", message: "consent_required", hint: "consent_required", details: null } };
    await p.evaluate((r) => { window.__cr = BMAuth.consentRetry(() => Promise.resolve(r)).then((v) => ({ v }), (e) => ({ declined: e.consentDeclined, msg: e.message })); }, refused);
    await sleep(900);
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1000);
    const rec = got.filter((x) => x && x.message === "health_consent" && x.detail && x.detail.stage === "record");
    ok(rec.length === 1 && rec[0].detail.status === 503 && await p.locator(SHEET).count() === 1,
      "the consent write failing is reported once (health_consent, stage record, status 503) and the sheet stays open (" + JSON.stringify(rec) + ")");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(1500);
    const cr = await p.evaluate(() => window.__cr);
    // (monitor.js sends one beacon per name and page, so each case below runs on a fresh page load)
    ok(m.db.health_consents.length === 1 && cr.v && cr.v.error && cr.v.error.message === "consent_required" && cr.declined === undefined,
      "agreed, and the database still says consent_required: fn's own result comes back, not flagged consentDeclined (" + JSON.stringify(cr) + ")");
    ok(!(await toastText(p)).includes(DECLINED), "no 'needs your OK' line after agreeing");
    await p.evaluate(() => BMAuth.withdrawHealthConsent()); await sleep(300);
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2000);
    await p.evaluate((r) => { window.__cr = BMAuth.consentRetry(() => Promise.resolve(r)).then((v) => ({ v }), (e) => ({ declined: e.consentDeclined, msg: e.message })); }, refused);
    await sleep(900); await p.click(SHEET + " [data-hc=agree]"); await sleep(1500);
    const crb = await p.evaluate(() => window.__cr);
    const still = got.filter((x) => x && x.message === "health_consent" && x.detail && x.detail.stage === "still_refused");
    ok(still.length === 1 && crb.v && crb.declined === undefined, "and it is reported (health_consent, stage still_refused) (" + still.length + ", " + JSON.stringify(crb) + ")");
    // a thrown consent error after agreeing: rethrown as it was, unflagged
    await p.evaluate(() => BMAuth.withdrawHealthConsent()); await sleep(300);
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2000);
    await p.evaluate(() => { window.__cr2 = BMAuth.consentRetry(() => Promise.reject(Object.assign(new Error("consent_required"), { code: "P0001", hint: "consent_required" }))).then((v) => ({ v }), (e) => ({ declined: e.consentDeclined, msg: e.message })); });
    await sleep(900); await p.click(SHEET + " [data-hc=agree]"); await sleep(1500);
    const cr2 = await p.evaluate(() => window.__cr2);
    ok(cr2.msg === "consent_required" && cr2.declined === undefined && got.filter((x) => x && x.detail && x.detail.stage === "still_refused").length === 2,
      "a thrown consent_required after agreeing is rethrown unflagged and reported (" + JSON.stringify(cr2) + ")");
    // Not now still flags it
    await p.evaluate(() => { BMAuth.withdrawHealthConsent(); });
    await sleep(500);
    await p.evaluate(() => { window.__cr3 = BMAuth.consentRetry(() => Promise.resolve("ran")).then((v) => ({ v }), (e) => ({ declined: e.consentDeclined })); });
    await sleep(900); await p.click(SHEET + " [data-hc=later]"); await sleep(600);
    ok((await p.evaluate(() => window.__cr3)).declined === true, "Not now: still flagged consentDeclined");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("12. No classifier (sb-errors.js blocked) and consent_required for a client that thinks consent is current: nothing dropped, retried on reload");
  {
    const seed = () => ({ profiles: [], saved_results: [], weight_log: [], health_consents: [{ id: "hc1", user_id: "U", version: POLICY_VERSION, consented_at: "2026-12-01T00:00:00Z" }] });
    const m = await member(b, { consent: false, seed }); const p = m.page;
    const block = (r) => r.abort();
    await m.ctx.route("**/assets/js/sb-errors.js*", block);
    await tdeeResult(p, m);
    ok(await p.evaluate(() => BMAuth.hasHealthConsent()) === true, "the page reads a current consent record (and keeps it)");
    m.db.health_consents = [];                            // withdrawn elsewhere: the database now answers consent_required
    await p.click(".bm-save [data-act=save]"); await sleep(6500);   // errors() gives up on the blocked script, then the write fails
    ok(await p.evaluate(() => !window.BMErrors), "sb-errors.js never loaded (BMErrors is missing)");
    const q = await queued(p), card = (await p.textContent(".bm-save")).replace(/\s+/g, " ");
    ok(q.length === 1 && q[0].calculator === "tdee", "the save stays queued on this device (" + q.length + ")");
    ok(!m.db.saved_results.length, "nothing was written");
    ok(/Couldn.t save just now/.test(card) && /kept on this device and will upload next time/.test(card), "the card shows the 'kept on this device' failure (" + card.trim() + ")");
    await m.ctx.unroute("**/assets/js/sb-errors.js*", block);
    await p.reload(); await sleep(3500);
    const asked = await p.locator(SHEET).count() === 1;
    ok(asked || m.db.saved_results.length === 1, "reloaded with sb-errors.js: the queued save is retried (the health sheet asks: " + asked + ")");
    if (asked) { await p.click(SHEET + " [data-hc=agree]"); await sleep(1800); }
    ok(m.db.saved_results.length === 1 && m.db.saved_results[0].client_id === q[0].client_id && !(await queued(p)).length, "after I agree the queued save is in the account and the queue is empty");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("13. A full save queue (P5's rule): the newest 50 are kept, the oldest dropped (a consent-held one too), and it says so");
  {
    const MAXQ = +(/var MAX_QUEUE = (\d+);/.exec(require("fs").readFileSync(require("path").join(__dirname, "../assets/js/auth.js"), "utf8")) || [])[1];
    ok(MAXQ > 0, "auth.js has a MAX_QUEUE constant (" + MAXQ + ")");
    const OVERFLOW = "Only your latest " + MAXQ + " unsaved results are kept on this device.";
    const m = await member(b, { consent: false, seed: noProfile, signedIn: false }); const p = m.page;
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1200);
    // the oldest is held back for consent (blocked: "consent"): it counts toward the 50 like any other
    const ids = await p.evaluate((n) => {
      const rows = []; for (let i = 0; i < n; i++) rows.push({ client_id: "old-" + i, calculator: "tdee", inputs: { weight: 150 + i }, results: {}, calculated_at: new Date(Date.now() - 1e6 + i).toISOString() });
      rows[0].blocked = "consent";
      localStorage.setItem("bm.saveQueue", JSON.stringify(rows)); return rows.map((r) => r.client_id);
    }, MAXQ);
    await tdeeResult(p, m);
    await p.click(".bm-save [data-act=save]");
    await p.waitForSelector(".bm-toast.on", { timeout: 10000 }).catch(() => {});
    const q = await queued(p), toastTxt = await p.$eval(".bm-toast.on", (e) => e.textContent).catch(() => "");
    const cid = await p.evaluate(() => document.querySelector(".bm-save").dataset.cid);
    ok(q.length === MAXQ && ids.slice(1).every((id, i) => q[i] && q[i].client_id === id), "the newest " + MAXQ + " are kept in order; the oldest (held back for consent) is dropped (" + q.length + ", first " + (q[0] && q[0].client_id) + ")");
    ok(!!cid && q.length && q[q.length - 1].client_id === cid, "the new save is queued, last");
    ok(toastTxt === OVERFLOW, "the toast says: " + OVERFLOW + " ('" + toastTxt + "')");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("14. Give your OK on /profile/ after Not now on the same page: the sheet opens again (P6)");
  {
    // a result held back for consent; on Saved results, Give your OK, Not now, then Give your OK again: that tap is an
    // explicit ask, so the real sheet opens again (healthConsent({ again: true })), and I agree sends the held result
    const m = await member(b, { consent: false, seed: noProfile }); const p = m.page;
    await tdeeResult(p, m);
    await p.click(".bm-save [data-act=save]"); await sleep(900);
    await p.click(SHEET + " [data-hc=later]"); await sleep(1100);
    const q0 = await queued(p);
    ok(q0.length === 1 && !m.db.health_consents.length && !m.db.saved_results.length, "set-up: one result held back on this device for consent, nothing written");
    await p.goto(m.BASE + "/profile/?view=results"); await sleep(2400);
    const give = p.locator("[data-blocked=consent] [data-act=consent]");
    ok(await give.count() === 1, "Saved results: the held-back result has a Give your OK button");
    await give.click(); await sleep(900);
    ok(await p.locator(SHEET).count() === 1, "the first Give your OK opens the health sheet");
    await p.click(SHEET + " [data-hc=later]"); await sleep(1100);
    ok(await p.locator(SHEET).count() === 0 && !m.db.health_consents.length && (await queued(p)).length === 1, "Not now on /profile/: the sheet closes, nothing written, the result stays queued");
    await p.locator("[data-blocked=consent] [data-act=consent]").click(); await sleep(900);
    ok(await p.locator(SHEET).count() === 1, "Give your OK again after Not now on the same page: the real health sheet opens again");
    await p.click(SHEET + " [data-hc=agree]"); await sleep(2000);
    ok(m.db.health_consents.length === 1 && m.db.health_consents[0].version === POLICY_VERSION, "I agree: exactly 1 health_consents row (" + m.db.health_consents.length + ")");
    ok(m.db.saved_results.length === 1 && m.db.saved_results[0].client_id === q0[0].client_id && !(await queued(p)).length, "the queue unblocks: the held result is saved and nothing is left queued (" + m.db.saved_results.length + " saved)");
    ok(!(await p.locator("[data-blocked=consent]").count()), "the 'waiting for your OK' note is gone");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
