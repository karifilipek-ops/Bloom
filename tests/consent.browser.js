// Health-data consent on the client (assets/js/auth.js, C29): the health sheet, the queue kept on "Not now", the
// automatic retry after "I agree", one sheet for concurrent callers, focus and Escape, and a re-ask after a policy
// version change. The members stand-in runs with consent: false, so like the database's consent trigger it answers
// consent_required to health-table writes while the account has no health_consents row.
// Synthetic data only; never contacts a real project. Needs the site served on BASE. Run: node tests/consent.browser.js
const { chromium } = require("playwright");
const { member, day, POLICY_VERSION } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHEET = "dialog[data-health-sheet][open]";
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
    ok(sh.buttons.join("|") === "I agree|Not now" && sh.link === "Health data policy" && sh.href === "/consumer-health-data/" && sh.modal, "buttons I agree and Not now, link Health data policy to /consumer-health-data/, modal");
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
    ok(/needs your OK to store health info/.test(await p.textContent(".bm-toast")), "a note says saving to the account needs consent");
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

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
