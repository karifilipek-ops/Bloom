// Members beta: two continuous saves (TDEE, Protein) from a signed-out result through a simulated sign-in return to
// Profile, Saved results and a reload. Simulated login: the provider redirect is answered locally; no real service.
// Also writes screencast frames to ./rec/ (run from a scratch folder). Run: node tests/members-saves.browser.js
// node saves.js -> two continuous runs (TDEE, Protein): result, Save sheet, sign-in return (simulated), confirmation,
// Profile, Saved results, reload. Checks value, units, pace and one saved record per run. Records each as a video.
const { chromium } = require("playwright"); const { member } = require("./members-harness"); const fs = require("fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits for an expected state instead of a fixed sleep (a slow runner takes longer to get there); each gives up after
// 10 s without failing by itself, so the assertion that follows reports what was actually there.
const until = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => {});
const cardHas = (p, re) => until(p, (src) => { const c = document.querySelector(".bm-save"); return !!c && new RegExp(src).test(c.innerText); }, re.source);
const profileHas = (p, text) => until(p, (t) => { const e = document.querySelector("#profile"); return !!e && e.textContent.includes(t); }, text);
const queueGone = (p) => until(p, () => localStorage.getItem("bm.saveQueue") === null);
const queueHas = (p, n, why) => until(p, ([n, why]) => { try { const q = JSON.parse(localStorage.getItem("bm.saveQueue") || "[]"); return q.length === n && (why === undefined || q.every((r) => (r.blocked || null) === why)); } catch (e) { return false; } }, [n, why]);
const sheetGone = (p) => until(p, () => !document.querySelector("dialog.mb-sheet[open]"));
const untilNode = async (cond) => { const t = Date.now(); while (!cond() && Date.now() - t < 10000) await sleep(50); };
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
async function run(name, url, setup, read, calc, unit) {
  const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, dpr: 2, signedIn: false, seed: "empty" }); const p = m.page;
  // "Continue with Google", simulated: the provider sends the browser straight back with a one-time code; the stand-in
  // database answers the code exchange with this account's session. No real sign-in service is contacted.
  await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
  const cdp = await m.ctx.newCDPSession(p); const frames = [];
  cdp.on("Page.screencastFrame", async (f) => { frames.push({ t: f.metadata.timestamp, d: f.data }); try { await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }); } catch (e) {} });
  await p.goto(m.BASE + url); await sleep(1500);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 780, maxHeight: 1688 });
  await setup(p); await sleep(1300); await p.waitForSelector(".bm-save [data-act=save]", { timeout: 10000 }).catch(() => {});
  const shown = await read(p);
  await p.evaluate(() => { const c = document.querySelector(".bm-save"); scrollBy({ top: c.getBoundingClientRect().top - 420, behavior: "instant" }); }); await sleep(500);
  await p.click(".bm-save [data-act=save]"); await sleep(1100);
  const chip = await p.textContent("dialog.mb-sheet[open] .bm-chip");
  ok(chip.includes(shown.value), name + ": the sheet shows the same value (" + shown.value + ")");
  await p.click("dialog.mb-sheet[open] .bm-google");
  // what the person sees on the way back, sampled every 100 ms until it settles: never "Update", never two answers
  const seen = new Set(); const t0 = Date.now();
  while (Date.now() - t0 < 4000) { try { const t = await p.evaluate(() => { const c = document.querySelector(".bm-save"); const tt = document.querySelector(".bm-toast.on"); return (c ? c.innerText.replace(/\s+/g, " ").trim() : "") + (tt ? " [toast: " + tt.textContent + "]" : ""); }); if (t) seen.add(t); } catch (e) {} await sleep(100); }
  console.log("    seen after return:", [...seen].join(" || "));
  ok([...seen].every((t) => !/still has|Update/i.test(t)) && [...seen].every((t) => !/\[toast/.test(t)), name + ": after return, never 'Update' and no second answer in a toast");
  const settled = await p.evaluate(() => document.querySelector(".bm-save").innerText.replace(/\s+/g, " ").trim());
  ok(new RegExp(calc === "tdee" ? "Calorie goal saved" : "Protein goal saved").test(settled) && /View in your profile/i.test(settled), name + ": settled: " + settled);
  const rows = m.db.saved_results.filter((r) => r.calculator === calc);
  ok(rows.length === 1, name + ": signed in, one saved record (" + rows.length + ")");
  const saved = rows[0] || {}; console.log("    inputs:", JSON.stringify(saved.inputs), "| shown pace:", shown.pace);
  ok(/saved/i.test(await p.textContent(".bm-save")), name + ": the result says it's saved");
  await p.click(".bm-save a:has-text('View in your profile')"); await p.waitForURL("**/profile/", { timeout: 10000 }).catch(() => {}); await profileHas(p, shown.value);
  ok(new URL(p.url()).pathname === "/profile/", name + ": the real View button opens Profile");
  const prof = await p.textContent("#profile"); console.log("    profile:", prof.slice(0, 220));
  ok(prof.includes(shown.value) && new RegExp(unit).test(prof), name + ": Profile shows " + shown.value + " " + unit);
  if (shown.pace) {   // the goal column shows the number; the pace it was saved at stays with the result in History
    await p.goto(m.BASE + "/profile/"); await profileHas(p, shown.value); const gt = await p.textContent("#profile"); console.log("    profile again:", gt.slice(0, 200));
    ok(gt.includes(shown.value), name + ": Profile (next visit) shows " + shown.value);
    await p.goto(m.BASE + "/profile/?view=results"); await p.waitForSelector("#profile [data-res]", { timeout: 10000 }).catch(() => {}); await p.click("#profile [data-res]");
    await until(p, (t) => { const d = document.querySelector("dialog.mb-sheet[open]"); return !!d && d.textContent.includes(t); }, shown.pace);
    const sh = await p.textContent("dialog.mb-sheet[open]"); console.log("    history:", sh.replace(/\s+/g, " ").slice(0, 160));
    ok(sh.includes(shown.value) && sh.includes(shown.pace), name + ": History keeps " + shown.value + " at the " + shown.pace + " pace");
    await p.keyboard.press("Escape"); await sleep(400);
  }
  await p.goto(m.BASE + "/profile/?view=results"); await profileHas(p, shown.value);
  ok((await p.textContent("#profile")).includes(shown.value), name + ": Saved results lists it");
  await p.reload(); await profileHas(p, shown.value); await sleep(2400);
  ok((await p.textContent("#profile")).includes(shown.value) && m.db.saved_results.filter((r) => r.calculator === calc).length === 1, name + ": after reload, still " + shown.value + " and still one record");
  await sleep(600); await cdp.send("Page.stopScreencast");
  if (process.env.REC) fs.mkdirSync("rec/" + name, { recursive: true }); let list = "";
  if (process.env.REC) frames.forEach((f, i) => { const n = `${name}/f${String(i).padStart(5, "0")}.jpg`; fs.writeFileSync("rec/" + n, Buffer.from(f.d, "base64")); const dur = i + 1 < frames.length ? frames[i + 1].t - f.t : 0.5; list += `file '${n}'\nduration ${Math.max(0.001, dur).toFixed(4)}\n`; });
  if (process.env.REC) fs.writeFileSync(`rec/${name}.txt`, list);
  ok(!m.errors.length, name + ": no page errors " + m.errors.join("; "));
  await b.close();
}
(async () => {
  // main (2026-12-23) disables a pace that would go under BMR, so "the fastest pace" is the last one that can be picked
  await run("save-tdee", "/calorie-calculator-tdee/", async (p) => {
    await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1400);
    const fast = p.locator("#g-pace button:not([disabled])").last(); if (await fast.count()) await fast.click();
  }, async (p) => ({ value: (await p.textContent("#g-cal")).trim(), pace: (await p.textContent("#g-rate")).trim(), paceKey: "pace" }), "tdee", "cal");
  await run("save-protein", "/protein-calculator-1/", async (p) => { await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); },
    async (p) => ({ value: (await p.textContent("#r-opt")).trim() }), "protein", "g");
  // TDEE after the return: a real change offers Update (and putting it back says saved again); a failed save on the
  // return never looks saved, and Try again saves it once
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", fail: { "saved_results:POST": 1 } }); const p = m.page;
    await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1500); await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1300); await p.waitForSelector(".bm-save [data-act=save]", { timeout: 10000 }).catch(() => {});
    await p.locator("#g-pace button:not([disabled])").last().click(); await sleep(400);
    await p.click(".bm-save [data-act=save]"); await sleep(1000); await p.click("dialog.mb-sheet[open] .bm-google");
    const seen = new Set(); const t0 = Date.now();
    while (Date.now() - t0 < 3500) { try { seen.add(await p.evaluate(() => document.querySelector(".bm-save").innerText.replace(/\s+/g, " ").trim())); } catch (e) {} await sleep(100); }
    ok([...seen].every((t) => !/goal saved/i.test(t)) && /Couldn.t save just now/.test([...seen].pop()), "failed save on the return: never shown as saved (" + [...seen].pop() + ")");
    ok(m.db.saved_results.length === 0, "failed save: nothing in the account yet");
    await p.click(".bm-save [data-act=save]"); await cardHas(p, /Calorie goal saved/); await sleep(1500);
    ok(/Calorie goal saved/.test(await p.textContent(".bm-save")) && m.db.saved_results.filter((r) => r.calculator === "tdee").length === 1, "Try again: saved once (" + (await p.textContent(".bm-save")).trim() + ", " + m.db.saved_results.length + ")");
    await p.locator("#g-pace button").first().click(); await cardHas(p, /still has the goal you saved before/);
    ok(/still has the goal you saved before/.test(await p.textContent(".bm-save")) && /Update my calorie goal/i.test(await p.textContent(".bm-save")), "a real change (Slow pace): Update is offered");
    await p.locator("#g-pace button:not([disabled])").last().click(); await cardHas(p, /Calorie goal saved/); await sleep(500);
    ok(/Calorie goal saved/.test(await p.textContent(".bm-save")), "back to the saved pace: saved again, no Update");
    await p.locator("#g-pace button").first().click(); await cardHas(p, /still has the goal you saved before/); await sleep(400);
    await p.click(".bm-save [data-act=update]"); await p.click(".bm-save [data-act=update]").catch(() => {});
    await cardHas(p, /Calorie goal saved/); await untilNode(() => m.db.saved_results.filter((r) => r.calculator === "tdee").length === 1); await sleep(1500);
    const rows = m.db.saved_results.filter((r) => r.calculator === "tdee");
    ok(rows.length === 1 && rows[0].inputs["g-slider"] !== 1 && /Calorie goal saved/.test(await p.textContent(".bm-save")), "Update (double tap): one record, the new pace (" + rows.length + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await b.close();
  }
  // Inside Instagram's browser (no Google): Save, sign in with a 6-digit email code, and the same tab shows it saved.
  // A new account (no health consent yet) answers the health-consent sheet ('I agree') before the upload.
  {
    const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0.0 (iPhone14,2; iOS 17_5; en_US)";
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", ua: IG, consent: false }); const p = m.page;
    await p.route("https://bmreview.supabase.co/auth/v1/verify**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m.session) }));
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500); await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); await sleep(1300);
    await p.click(".bm-save [data-act=save]"); await sleep(1000);
    ok(!(await p.$("dialog.mb-sheet[open] .bm-google")) && !!(await p.$("dialog.mb-sheet[open] input[type=email]")), "in-app: the sheet offers the email code, not Google");
    await p.fill("dialog.mb-sheet[open] input[type=email]", "reel.viewer@example.com"); await p.click('dialog.mb-sheet[open] [data-si="send"]');
    await p.waitForSelector("dialog.mb-sheet[open] input[autocomplete=one-time-code]");
    await p.fill("dialog.mb-sheet[open] input[autocomplete=one-time-code]", "123456");   // 6 digits verify by themselves
    const asked = await p.waitForSelector("dialog.mb-sheet[open] [data-hc=agree]", { timeout: 10000 }).then(() => true, () => false);
    ok(asked, "in-app: after the code, the first save asks for health consent ([data-hc=agree])");
    if (asked) await p.click("dialog.mb-sheet[open] [data-hc=agree]");
    await p.waitForFunction(() => /Protein goal saved/.test(document.querySelector(".bm-save").innerText), null, { timeout: 10000 }).catch(() => {});
    ok(/Protein goal saved/.test(await p.textContent(".bm-save")) && m.db.saved_results.filter((r) => r.calculator === "protein").length === 1, "in-app: after the code, 'Protein goal saved' in the same tab and one saved record (" + (await p.textContent(".bm-save")).trim() + ")");
    const qlen = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.saveQueue") || "[]").length);
    ok(m.db.health_consents.length === 1 && m.db.saved_results.length === 1 && qlen === 0, "in-app: 'I agree' leaves exactly one health_consents row, one saved_results row and an empty bm.saveQueue (" + m.db.health_consents.length + ", " + m.db.saved_results.length + ", " + qlen + ")");
    ok(!m.errors.length, "in-app: no page errors " + m.errors.join("; "));
    await b.close();
  }
  await p5();
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();

// ---------- P5: the save sheet's guard and focus, held-back saves (the cap, consent), sign-out with pending saves ----------
const { targets48 } = require("./lib/hitbox"); const { axe } = require("./lib/axe"); const { R } = require("./members-harness");
const QK = "bm.saveQueue", UID = "11111111-2222-3333-4444-555555555555", TOKEN = "sb-bmreview-auth-token";
const LIMIT_COPY = "You\u2019ve saved 1,000 results. Delete a few in your profile\u2019s History to save more.";
const CONSENT_COPY = "Kept on this device. Saving to your profile needs your OK to store health info.";
// n saved results for the stand-in account (R.protein shapes, distinct ids and client ids)
const many = (n) => Array.from({ length: n }, (_, i) => Object.assign(R.protein(1 + (i % 300)), { id: "r-many-" + i, client_id: "c-many-" + i }));
const seedRows = (n, extra) => () => Object.assign({ profiles: [require("./members-harness").SEEDS.empty().profiles[0]], saved_results: many(n), weight_log: [] }, extra || {});
const q = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), QK);
const posts = (m) => m.log.filter((x) => x.m === "POST" && x.path === "/rest/v1/saved_results").length;
const blockedRow = (cid, why, owner) => ({ client_id: cid, calculator: "protein", inputs: { units: "imperial", weight: 187 }, results: { r_opt: "150" }, calculated_at: new Date().toISOString(), owner: owner === undefined ? UID : owner, blocked: why });
async function protein(p, m) {   // a protein result on screen, card ready
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500); await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); await sleep(1300);
  await p.waitForSelector(".bm-save [data-act=save]", { timeout: 10000 }).catch(() => {});
  await p.evaluate(() => { const c = document.querySelector(".bm-save"); scrollTo({ top: scrollY + c.getBoundingClientRect().top - 120, behavior: "instant" }); }); await sleep(300);
}
const cardText = (p) => p.evaluate(() => document.querySelector(".bm-save").innerText.replace(/\s+/g, " ").trim());
async function p5() {
  // 1. Double tap and fast taps never cancel the save; a real tap outside still closes it
  for (const reduced of [false, true]) {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", reduced }); const p = m.page;
    await protein(p, m);
    await p.dblclick(".bm-save [data-act=save]"); await sleep(1000);
    const open1 = !!(await p.$("dialog.mb-sheet[open]")), rows = await q(p);
    ok(open1 && rows && rows.length === 1, (reduced ? "reduced motion: " : "") + "double tap on Save: the sheet is still open after 1s and 1 pending save (" + open1 + ", " + (rows && rows.length) + ")");
    await p.keyboard.press("Escape"); await sleep(900);
    await p.click(".bm-save [data-act=save]"); await sleep(reduced ? 120 : 400); await p.mouse.click(195, 40); await sleep(300);
    ok(!!(await p.$("dialog.mb-sheet[open]")), (reduced ? "reduced motion: " : "") + "a tap outside right after opening (" + (reduced ? 120 : 400) + " ms) does not close it");
    await sleep(reduced ? 400 : 700); await p.mouse.click(195, 40); await sleep(reduced ? 200 : 900);
    ok(!(await p.$("dialog.mb-sheet[open]")) && (await q(p)) === null, (reduced ? "reduced motion: " : "") + "a tap outside once it settled closes it and drops the pending save");
    ok(!m.errors.length, "double tap: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 2. Escape, 'Maybe later' and X give focus back to Save and clear the pending row; 48px targets; axe
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty" }); const p = m.page;
    await protein(p, m);
    for (const how of ["Escape", "Maybe later", "X"]) {
      await p.focus(".bm-save [data-act=save]"); await p.keyboard.press("Enter"); await p.waitForSelector("dialog.mb-sheet[open]", { timeout: 10000 }).catch(() => {}); await sleep(900);
      if (how === "Escape") await p.keyboard.press("Escape");
      else if (how === "Maybe later") await p.click("dialog.mb-sheet[open] [data-act=later]");
      else await p.click("dialog.mb-sheet[open] [data-mb=close]");
      await until(p, () => !document.querySelector("dialog.mb-sheet[open]") && !!document.activeElement && document.activeElement.matches(".bm-save .bm-savebtn")); await sleep(900);
      const f = await p.evaluate(() => { const a = document.activeElement; return a && a.matches(".bm-save .bm-savebtn") ? "save" : a ? a.tagName + "." + a.className : "none"; });
      ok(f === "save" && (await q(p)) === null, how + ": focus is back on Save (" + f + ") and nothing is pending");
    }
    await p.click(".bm-save [data-act=save]"); await sleep(1000);
    const t = await targets48(p, "dialog.mb-sheet[open]");
    ok(!t.small.length, "save sheet: every link and button is at least 48x48 (" + (t.small.join("; ") || t.boxes.length + " checked") + ")");
    ok(!t.overlaps.length, "save sheet: no two targets overlap (" + t.overlaps.map((x) => x.join(" / ")).join("; ") + ")");
    const v = await axe(p, ["dialog.mb-sheet[open]"]);
    ok(!v.length, "save sheet: axe, 0 violations (" + v.map((x) => x.id + " " + x.targets.join(",")).join("; ") + ")");
    await b.close();
  }
  // 3. At the cap: the limit copy, kept and marked, History's note, no retry on reload, sent after a delete in History
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(1000) }); const p = m.page;
    await protein(p, m);
    await p.click(".bm-save [data-act=save]"); await cardHas(p, new RegExp(LIMIT_COPY)); await queueHas(p, 1, "limit"); await sleep(1500);
    const rows = await q(p), txt = await cardText(p);
    ok(txt.includes(LIMIT_COPY), "cap: the card shows the limit copy (" + txt + ")");
    ok(rows && rows.length === 1 && rows[0].blocked === "limit" && rows[0].owner === UID, "cap: the save stays on this device, blocked: 'limit' (" + JSON.stringify(rows && rows.map((r) => r.blocked)) + ")");
    ok(m.db.saved_results.length === 1000, "cap: the account still has 1,000");
    await p.goto(m.BASE + "/profile/?view=results"); await p.waitForSelector('[data-blocked="limit"]', { timeout: 10000 }).catch(() => {});
    const note = await p.$eval('[data-blocked="limit"]', (e) => ({ t: e.textContent, role: e.getAttribute("role") })).catch(() => null);
    ok(note && note.role === "status" && note.t === "1 result on this device is waiting for space. Delete a saved result to make room.", "cap: History shows the 'waiting for space' note, role=status (" + JSON.stringify(note) + ")");
    const before = posts(m);
    await p.reload(); await sleep(2500); await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(2000);
    ok(posts(m) === before, "cap: reloads within 24 hours send no insert (" + (posts(m) - before) + ")");
    await p.goto(m.BASE + "/profile/?view=results"); await p.waitForSelector("#profile [data-res]", { timeout: 10000 }).catch(() => {});
    await p.click("#profile [data-res]"); await p.waitForSelector("dialog.mb-sheet[open] [data-act=del-res]", { timeout: 10000 }).catch(() => {});
    await p.click("dialog.mb-sheet[open] [data-act=del-res]"); await sleep(200); await p.click("dialog.mb-sheet[open] [data-act=del-res]");
    await queueGone(p); await untilNode(() => m.db.saved_results.some((r) => r.client_id === rows[0].client_id)); await until(p, () => !document.querySelector('[data-blocked="limit"]')); await sleep(2500);
    const left = await q(p), mine = m.db.saved_results.filter((r) => r.client_id === rows[0].client_id).length;
    ok(posts(m) > before && mine === 1 && m.db.saved_results.length === 1000 && left === null, "cap: after deleting one in History it uploads (" + mine + ", " + m.db.saved_results.length + ", queue " + JSON.stringify(left) + ")");
    ok(!(await p.$('[data-blocked="limit"]')), "cap: History's note is gone");
    ok(!m.errors.length, "cap: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 4. The 24-hour retry, without a delete on this device (space freed elsewhere), in three time zones
  for (const tz of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(1000), timezoneId: tz }); const p = m.page;
    const T0 = Date.parse("2026-12-18T23:30:00Z"); await m.clock(T0);
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500);
    await p.evaluate(([k, row, uid]) => { localStorage.setItem(k, JSON.stringify([row])); localStorage.setItem("bm.unblockAt." + uid, String(Date.now())); }, [QK, blockedRow("c-held-1", "limit"), UID]);
    const p0 = posts(m);
    await p.reload(); await sleep(2000);
    ok(posts(m) === p0, tz + ": a reload within 24 hours sends no insert");
    m.db.saved_results.pop();                                    // space freed on another device: 999
    m.sb.advanceNow(24 * 3600e3 + 60e3); await p.clock.fastForward(24 * 3600e3 + 60e3);
    await p.reload(); await queueGone(p); await untilNode(() => m.db.saved_results.some((r) => r.client_id === "c-held-1")); await sleep(2500);
    ok(posts(m) === p0 + 1 && m.db.saved_results.length === 1000 && m.db.saved_results.some((r) => r.client_id === "c-held-1") && (await q(p)) === null, tz + ": 24 h + 1 min later the reload uploads it (" + m.db.saved_results.length + ", queue " + JSON.stringify(await q(p)) + ")");
    await p.evaluate(([k, row]) => localStorage.setItem(k, JSON.stringify([row])), [QK, blockedRow("c-held-2", "limit")]);
    const p1 = posts(m);
    await p.reload(); await sleep(2000);
    ok(posts(m) === p1 && ((await q(p)) || []).length === 1, tz + ": a second reload in the same 24 hours, back at the cap, sends no insert");
    ok(!m.errors.length, tz + ": no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 5. Retry when History loads with room, and on a new sign-in
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(999) }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1200);
    await p.evaluate(([k, row, uid]) => { localStorage.setItem(k, JSON.stringify([row])); localStorage.setItem("bm.unblockAt." + uid, String(Date.now())); }, [QK, blockedRow("c-held-3", "limit"), UID]);
    await p.goto(m.BASE + "/profile/?view=results"); await queueGone(p); await untilNode(() => m.db.saved_results.some((r) => r.client_id === "c-held-3"));
    ok(m.db.saved_results.some((r) => r.client_id === "c-held-3") && (await q(p)) === null, "History load with room: the held-back save uploads, no delete or clock change");
    await b.close();
  }
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: seedRows(999) }); const p = m.page;
    await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500);
    await p.evaluate(([k, row, uid]) => { localStorage.setItem(k, JSON.stringify([row])); localStorage.setItem("bm.unblockAt." + uid, String(Date.now())); }, [QK, blockedRow("c-held-4", "limit"), UID]);
    await p.reload(); await sleep(1500);
    await p.click(".bm-acct-btn"); await p.waitForSelector("dialog.bm-signsheet[open] .bm-google"); await sleep(750); await p.click("dialog.bm-signsheet[open] .bm-google");
    await queueGone(p); await untilNode(() => m.db.saved_results.some((r) => r.client_id === "c-held-4"));
    ok(m.db.saved_results.some((r) => r.client_id === "c-held-4") && (await q(p)) === null, "new sign-in: the held-back save uploads on SIGNED_IN (" + JSON.stringify(await q(p)) + ")");
    ok(!m.errors.length, "sign-in retry: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 6. Consent (consent: false: no health_consents row): X6's health sheet asks before the first write. 'Not now' holds
  // the save back (blocked: 'consent'); its card's button asks again, and 'I agree' uploads it with no reload.
  const SHEET = "dialog[data-health-sheet][open]";
  // counts every health sheet that opens on the page (window.__asks), and answers it: "later" or "agree"
  const countAsks = (ctx) => ctx.addInitScript(() => {
    window.__asks = 0; const seen = new WeakSet();
    new MutationObserver(() => { const d = document.querySelector("dialog[data-health-sheet]"); if (d && !seen.has(d)) { seen.add(d); window.__asks++; } })
      .observe(document, { subtree: true, childList: true, attributes: true });
  });
  const answer = async (p, how) => { await p.waitForSelector(SHEET, { timeout: 5000 }); await p.click(SHEET + ' [data-hc="' + how + '"]'); await sleep(1500); };
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(3), consent: false }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(800);
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await answer(p, "later"); await queueHas(p, 1, "consent"); await cardHas(p, new RegExp(CONSENT_COPY)); await sleep(1500);
    let rows = await q(p);
    ok(rows && rows.length === 1 && rows[0].blocked === "consent", "consent, 'Not now': the save is kept, blocked: 'consent'");
    ok((await cardText(p)).includes(CONSENT_COPY), "consent, 'Not now': the card says '" + CONSENT_COPY + "'");
    await p.goto(m.BASE + "/profile/?view=results"); await p.waitForSelector('[data-blocked="consent"]', { timeout: 10000 }).catch(() => {});
    const note = await p.$eval('[data-blocked="consent"]', (e) => ({ t: e.textContent, role: e.getAttribute("role") })).catch(() => null);
    ok(note && note.role === "status" && note.t.startsWith("1 result on this device is waiting for your OK to store health info."), "consent: History's note, role=status (" + JSON.stringify(note) + ")");
    await b.close();
  }
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(3), consent: false }); const p = m.page; await countAsks(m.ctx);
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await answer(p, "later"); await queueHas(p, 1, "consent"); await cardHas(p, new RegExp(CONSENT_COPY)); await sleep(1500);
    ok((await p.evaluate(() => window.__asks)) === 1 && ((await q(p)) || [{}])[0].blocked === "consent" && (await cardText(p)).includes(CONSENT_COPY), "consent: the health sheet is asked once; 'Not now' keeps the row and the card copy");
    await p.click(".bm-save [data-act=save]", { timeout: 3000 }).catch(() => {}); await answer(p, "agree").catch(() => {}); await cardHas(p, /Protein goal saved/); await queueGone(p); await sleep(500);
    ok(m.db.health_consents.length === 1 && m.db.saved_results.length === 4 && (await q(p)) === null && /Protein goal saved/.test(await cardText(p)), "consent: the card's button asks again; 'I agree' writes one consent and the save uploads with no reload (" + m.db.health_consents.length + ", " + m.db.saved_results.length + ")");
    await b.close();
  }
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(1000), consent: false }); const p = m.page; await countAsks(m.ctx);
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await answer(p, "agree"); await queueHas(p, 1, "limit"); await cardHas(p, new RegExp(LIMIT_COPY)); await sleep(1000);
    const rows = await q(p);
    ok((await p.evaluate(() => window.__asks)) === 1 && m.db.health_consents.length === 1, "both refusals: the consent sheet comes first, once");
    ok(rows && rows.length === 1 && rows[0].blocked === "limit" && (await cardText(p)).includes(LIMIT_COPY), "both refusals: after 'I agree' the retry gets the limit state (" + JSON.stringify(rows) + ")");
    await b.close();
  }
  // 7. Sign-out with a save that didn't reach the account: the confirm sheet, then the exact local clean-up
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty", fail: { "saved_results:POST": 10 } }); const p = m.page;
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await sleep(1500);
    const keep = { "bm.weighins": JSON.stringify([{ date: "2026-12-01", weight: 180, unit: "lb" }]), "bm.weightSettings": JSON.stringify({ preferred_unit: "lb" }), "bm.notrack": "1" };
    await p.evaluate(([k, keep, rows, uid]) => {
      const qq = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(qq.concat(rows)));
      Object.keys(keep).forEach((x) => localStorage.setItem(x, keep[x]));
      localStorage.setItem("bm.resume", JSON.stringify({ page: "/x/", t: Date.now() })); localStorage.setItem("bm.pendingDelete", JSON.stringify(["c-old"]));
      localStorage.setItem("bm.unblockAt." + uid, String(Date.now())); localStorage.setItem("sb-bmreview-auth-token-code-verifier", "v");
      sessionStorage.setItem("bm.charDraft." + uid, "{}"); sessionStorage.setItem("bm.charDraft.99999999-0000-0000-0000-000000000000", "{}");
    }, [QK, keep, [blockedRow("c-unowned", null, null), blockedRow("c-other", null, "99999999-0000-0000-0000-000000000000")], UID]);
    const outSheet = async () => { await p.click(".bm-acct-btn"); await sleep(400); await p.click(".bm-acct-menu [data-act=out]"); await p.waitForSelector("dialog.mb-sheet[open] [data-act=out-anyway]", { timeout: 10000 }).catch(() => {}); return p.$eval("dialog.mb-sheet[open]", (d) => d.innerText.replace(/\s+/g, " ")).catch(() => null); };
    const s1 = await outSheet().catch(() => null);
    ok(s1 && s1.includes("1 result hasn\u2019t reached your profile yet. Signing out removes it from this device."), "sign-out: the confirm sheet names the pending save (" + s1 + ")");
    // measured once the sheet has settled: its content steps in, and boxes mid-animation can overlap
    await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 5000 }).catch(() => {}); await sleep(200);
    const t48 = await targets48(p, "dialog.mb-sheet[open]");
    ok(!t48.small.length && !t48.overlaps.length, "sign-out sheet: 48px targets, no overlaps (" + t48.small.join("; ") + (t48.overlaps.length ? " | overlaps: " + t48.overlaps.map((x) => x.join(" / ")).join("; ") : "") + ")");
    const before = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    await p.click("dialog.mb-sheet[open] [data-act=stay]", { timeout: 3000 }).catch(() => {}); await sheetGone(p); await sleep(1200);
    const after = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    ok(after === before && (await p.evaluate(() => !!(window.BMAuth.user()))), "sign-out: 'Stay signed in' keeps everything and the session");
    await outSheet().catch(() => null); await p.click("dialog.mb-sheet[open] [data-act=out-anyway]", { timeout: 3000 }).catch(() => {});
    await until(p, (tk) => !localStorage.getItem(tk) && !window.BMAuth.user(), TOKEN); await sleep(1500);
    const ls = await p.evaluate(() => Object.assign({}, localStorage));
    const qq = JSON.parse(ls[QK] || "[]");
    ok(!qq.some((r) => r.owner === UID) && !ls["bm.resume"] && !ls["bm.pendingDelete"] && !ls["bm.unblockAt." + UID] && !ls[TOKEN] && !ls[TOKEN + "-code-verifier"], "sign-out anyway: none of this account's keys are left (" + Object.keys(ls).join(", ") + ")");
    const ss = await p.evaluate(() => Object.keys(sessionStorage));
    ok(!ss.includes("bm.charDraft." + UID) && ss.includes("bm.charDraft.99999999-0000-0000-0000-000000000000"), "sign-out anyway: this account's character draft (bm.charDraft.<uid>, this tab) is gone, another account's stays (" + ss.join(", ") + ")");
    ok(Object.keys(keep).every((k) => ls[k] === keep[k]) && qq.map((r) => r.client_id).sort().join() === "c-other,c-unowned", "sign-out anyway: local weigh-ins, settings, notrack, the unowned and other-account saves are unchanged (" + qq.map((r) => r.client_id) + ")");
    ok(!m.errors.length, "sign-out: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 9. One slot free, three saves held back at the cap: the database refuses a batch whole at the cap, so the page
  // sends them one at a time after a batch is refused: exactly one goes in, the other two stay held back, no loop
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(999) }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1200);
    await p.evaluate(([k, rows, uid]) => { localStorage.setItem(k, JSON.stringify(rows)); localStorage.setItem("bm.unblockAt." + uid, String(Date.now())); },
      [QK, ["c-three-1", "c-three-2", "c-three-3"].map((c) => blockedRow(c, "limit")), UID]);
    const p0 = posts(m);
    await p.goto(m.BASE + "/profile/?view=results"); await queueHas(p, 2, "limit"); await untilNode(() => m.db.saved_results.length === 1000); await sleep(3500);
    const rows = (await q(p)) || [], inDb = m.db.saved_results.filter((r) => /^c-three-/.test(r.client_id)).map((r) => r.client_id);
    ok(inDb.length === 1 && m.db.saved_results.length === 1000, "999 saved + 3 held back, History load: exactly 1 uploads (" + inDb.join(",") + ", " + m.db.saved_results.length + " in the account)");
    ok(rows.length === 2 && rows.every((r) => r.blocked === "limit" && r.owner === UID) && !rows.some((r) => inDb.includes(r.client_id)), "  the other 2 stay on this device, blocked: 'limit' (" + JSON.stringify(rows.map((r) => [r.client_id, r.blocked])) + ")");
    await sleep(2500);
    const sent = posts(m) - p0;
    ok(sent >= 2 && sent <= 4, "  a bounded number of inserts, no loop (" + sent + ")");
    await p.reload(); await sleep(3000);
    ok(posts(m) - p0 === sent && ((await q(p)) || []).length === 2, "  a reload at the cap sends nothing more (" + (posts(m) - p0) + ")");
    ok(!m.errors.length, "one slot free: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 10. What reaches error monitoring: a refusal the queue holds back (the cap, consent) is not reported; a server
  // error is reported once, with its status
  {
    const spy = (ctx) => ctx.addInitScript(() => { window.__reps = []; window.BMReport = (n, d) => { window.__reps.push([n, d]); }; });
    const ups = (p) => p.evaluate(() => (window.__reps || []).filter((x) => x[0] === "saved_results_upload"));
    for (const [what, opts, check] of [
      ["the cap", { seed: seedRows(1000) }, (rows) => rows.length === 1 && rows[0].blocked === "limit"],
      ["no consent", { seed: seedRows(3), consent: false }, (rows) => rows.length === 1 && rows[0].blocked === "consent"],
    ]) {
      const b = await chromium.launch(); const m = await member(b, Object.assign({ width: 390, height: 844 }, opts)); const p = m.page; await spy(m.ctx);
      await protein(p, m); await p.click(".bm-save [data-act=save]"); await sleep(1500);
      if (opts.consent === false) await answer(p, "later");   // the health sheet asks first: 'Not now'
      await queueHas(p, 1, what === "the cap" ? "limit" : "consent"); await sleep(1500);
      const rows = (await q(p)) || [], r = await ups(p);
      ok(r.length === 0 && check(rows), "refused for " + what + ": no BMReport('saved_results_upload'), the row is kept (" + JSON.stringify(r) + ", " + JSON.stringify(rows.map((x) => x.blocked)) + ")");
      await b.close();
    }
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty", fail: { "saved_results:POST": { count: 1, status: 500, body: { message: "boom" } } } }); const p = m.page; await spy(m.ctx);
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await until(p, () => (window.__reps || []).some((x) => x[0] === "saved_results_upload")); await queueHas(p, 1, null); await sleep(1500);
    const r = await ups(p), rows = (await q(p)) || [];
    ok(r.length === 1 && r[0][1].status === 500 && r[0][1].stage === "upload" && rows.length === 1 && !rows[0].blocked, "a 500: exactly one BMReport('saved_results_upload') with status 500, the row kept to retry (" + JSON.stringify(r) + ")");
    await b.close();
  }
  // 7b. The session can't be removed from this browser: the sign-out says so ({ok:false}) and nothing of the account
  // is cleared (its pending saves, resume note and Habits keys stay with the session)
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500);
    await p.evaluate(([k, rows]) => { localStorage.setItem(k, JSON.stringify(rows)); localStorage.setItem("bm.resume", JSON.stringify({ page: "/x/", t: Date.now() })); localStorage.setItem("bm.habits.draft", "{}"); },
      [QK, [blockedRow("c-keep-1", "limit"), blockedRow("c-keep-2", null)]]);
    const r = await p.evaluate(() => {
      const rm = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (k) { if (/-auth-token$/.test(String(k))) return; return rm.call(this, k); };   // the session can't be removed
      return window.BMAuth.signOut({ skipHooks: true }).then((x) => { Storage.prototype.removeItem = rm; return x; });
    });
    const ls = await p.evaluate(() => Object.assign({}, localStorage)), rows = JSON.parse(ls[QK] || "[]");
    ok(r && r.ok === false && !r.cancelled && !!ls[TOKEN], "token can't be removed: signOut resolves {ok:false} and the session is still there (" + JSON.stringify(r) + ")");
    ok(rows.filter((x) => x.owner === UID).map((x) => x.client_id).join() === "c-keep-1,c-keep-2" && !!ls["bm.resume"] && !!ls["bm.habits.draft"], "  nothing local was cleared: the account's 2 pending saves, the resume note and Habits keys stay (" + Object.keys(ls).join(", ") + ")");
    await p.reload(); await until(p, () => !!(window.BMAuth && window.BMAuth.user && window.BMAuth.user())); await untilNode(() => ["c-keep-1", "c-keep-2"].every((c) => m.db.saved_results.some((r) => r.client_id === c)));
    ok(await p.evaluate(() => !!(window.BMAuth.user && window.BMAuth.user())) && ["c-keep-1", "c-keep-2"].every((c) => m.db.saved_results.some((r) => r.client_id === c)), "  after a reload the session is back and the 2 kept saves reach the account");
    ok(!m.errors.length, "token can't be removed: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 7c. 'Maybe later' and X ignore a tap in the first moments after the sheet opens (a fast second tap of Save can land
  // on them), like the backdrop; after that they close it as usual
  // (reduced motion: the sheet is in place at once, so a real tap lands on the control; with motion it is still sliding
  // in at 100 ms, so the click is sent to the control directly)
  for (const [how, reduced] of [["Maybe later", true], ["X", true], ["Maybe later", false], ["X", false]]) {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", reduced }); const p = m.page;
    await protein(p, m);
    const sel = how === "X" ? "dialog.mb-sheet[open] [data-mb=close]" : "dialog.mb-sheet[open] [data-act=later]";
    const tag = how + (reduced ? " (reduced motion)" : "");
    await p.click(".bm-save [data-act=save]"); await p.waitForSelector(sel, { state: "attached" }); await sleep(100);
    if (reduced) await p.click(sel, { timeout: 150 }).catch(() => {}); else await p.evaluate((s) => document.querySelector(s).click(), sel);
    await sleep(900);
    ok(!!(await p.$("dialog.mb-sheet[open]")) && ((await q(p)) || []).length === 1, tag + " tapped about 100 ms after opening: the sheet stays open and the pending save is kept");
    await p.click(sel, { timeout: 3000 }).catch(() => {}); await sheetGone(p); await queueGone(p); await sleep(1000);
    ok(!(await p.$("dialog.mb-sheet[open]")) && (await q(p)) === null, tag + " after the guard: the sheet closes and nothing is pending");
    ok(!m.errors.length, tag + " guard: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 7d. Signed in from inside the save sheet (email code): the sheet closes with the card saving, and focus goes to the
  // card (its Save button is gone), never to the page body
  {
    const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0.0 (iPhone14,2; iOS 17_5; en_US)";
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", ua: IG }); const p = m.page;
    await p.route("https://bmreview.supabase.co/auth/v1/verify**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m.session) }));
    await protein(p, m);
    await p.focus(".bm-save [data-act=save]"); await p.keyboard.press("Enter"); await sleep(1000);
    await p.fill("dialog.mb-sheet[open] input[type=email]", "reel.viewer@example.com"); await p.click('dialog.mb-sheet[open] [data-si="send"]');
    await p.waitForSelector("dialog.mb-sheet[open] input[autocomplete=one-time-code]");
    m.setSlow(2500);                                   // the upload is still on its way when the sheet closes: the card is 'saving'
    await p.fill("dialog.mb-sheet[open] input[autocomplete=one-time-code]", "123456");   // 6 digits verify by themselves
    const seen = new Set(); const t0 = Date.now();
    while (Date.now() - t0 < 5000) { seen.add(await p.evaluate(() => { const a = document.activeElement, c = document.querySelector(".bm-save"); return document.querySelector("dialog.mb-sheet[open]") ? "sheet" : !a || a === document.body ? "BODY" : c && c.contains(a) ? "card" : a.tagName; })); await sleep(50); }
    const end = [...seen].pop(); m.setSlow(0);
    ok(end === "card" && !seen.has("BODY"), "in-sheet sign-in: once the sheet closes, focus is inside the result card, never BODY (" + [...seen].join(" > ") + ")");
    ok(!m.errors.length, "in-sheet sign-in focus: no page errors " + m.errors.join("; "));
    await b.close();
  }
  // 8. Queue overflow: only the latest 50, and it says so
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty" }); const p = m.page;
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1000);
    await p.evaluate(([k, rows]) => localStorage.setItem(k, JSON.stringify(rows)), [QK, Array.from({ length: 50 }, (_, i) => blockedRow("c-q" + i, null, null))]);
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await sleep(800);
    const rows = await q(p), toastTxt = await p.$eval(".bm-toast.on", (e) => e.textContent).catch(() => "");
    ok(rows && rows.length === 50 && rows[0].client_id === "c-q1" && toastTxt === "Only your latest 50 unsaved results are kept on this device.", "queue overflow: 50 kept, the oldest dropped, and the toast says so (" + (rows && rows.length) + ", '" + toastTxt + "')");
    await b.close();
  }
  // 9. The signed-in code (assets/js/auth-member.js, loaded by auth.js): a signed-out visitor never asks for it; once a
  // session exists it is fetched once; signing out never waits for it (before it arrives, when it can't load, or when
  // its request never answers): the hooks run, the session goes and everything of this account is cleared. A load
  // that never answers or whose factory throws counts as failed (one report) and a later call tries again. A save
  // refused for consent is held back at once, without waiting for it.
  const MEMBER_JS = /\/assets\/js\/auth-member\.js/;
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty" }); const p = m.page;
    const got = []; p.on("request", (r) => { if (MEMBER_JS.test(r.url())) got.push(r.url()); });
    await protein(p, m); await p.click(".bm-save [data-act=save]"); await sleep(1200);
    const sheet = !!(await p.$("dialog.mb-sheet[open]"));
    await p.goto(m.BASE + "/"); await sleep(1500);
    ok(sheet && got.length === 0 && await p.evaluate(() => !window.BMAuthMember && !window.BMAuth.user()),
      "auth-member.js: a signed-out visitor never requests it (a calculator with Save and its sign-in sheet, then home: " + got.length + " requests)");
    ok(!m.errors.length, "auth-member.js signed out: no page errors " + m.errors.join("; "));
    await b.close();
  }
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    const got = []; p.on("request", (r) => { if (MEMBER_JS.test(r.url())) got.push(r.url()); });
    await p.route("**/assets/js/auth-member.js*", async (r) => { await sleep(3000); await r.continue(); });
    await p.goto(m.BASE + "/protein-calculator-1/", { waitUntil: "domcontentloaded" });   // its load event waits for the held-back file
    await p.waitForFunction(() => window.BMAuth && window.BMAuth.user && window.BMAuth.user(), null, { timeout: 10000 }).catch(() => {});
    const early = await p.evaluate(() => !window.BMAuthMember);
    const r = await p.evaluate((tk) => { window.__hook = 0; BMAuth.beforeSignOut(() => { window.__hook++; });
      return BMAuth.signOut().then((x) => ({ x, hook: window.__hook, loaded: typeof window.BMAuthMember === "function", token: !!localStorage.getItem(tk), user: !!BMAuth.user() })); }, TOKEN);
    ok(got.length === 1 && early, "auth-member.js: requested once a session exists, while signed in (" + got.length + " request, not yet in when signOut was called: " + early + ")");
    ok(r.x && r.x.ok === true && r.hook === 1 && !r.loaded && !r.token && !r.user, "BMAuth.signOut called before auth-member.js arrived: doesn't wait for it, runs the hook added early, signs out (" + JSON.stringify(r) + ")");
    await p.reload(); await sleep(1500);
    ok(got.length === 1, "auth-member.js: signed out again, the next page doesn't request it (" + got.length + " in all)");
    ok(!m.errors.length, "auth-member.js signed in: no page errors " + m.errors.join("; "));
    await b.close();
  }
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    await m.ctx.addInitScript(() => { window.__reports = []; window.BMReport = (n, d) => { window.__reports.push([n, d]); }; });
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1200);
    const OTHER = "99999999-0000-0000-0000-000000000000";
    await p.evaluate(([k, rows, uid, other]) => {
      localStorage.setItem(k, JSON.stringify(rows)); localStorage.setItem("bm.resume", JSON.stringify({ page: "/x/", t: Date.now() }));
      localStorage.setItem("bm.pendingDelete", JSON.stringify(["c-old"])); localStorage.setItem("bm.unblockAt." + uid, String(Date.now()));
      localStorage.setItem("bm.habits.draft", "{}"); localStorage.setItem("bm.habitsView", "week");
      sessionStorage.setItem("bm.charDraft." + uid, "{}"); sessionStorage.setItem("bm.habitsOk." + uid, "1"); sessionStorage.setItem("bm.charDraft." + other, "{}");
    }, [QK, [blockedRow("c-keep", "limit")], UID, OTHER]);
    await p.route("**/assets/js/auth-member.js*", (r) => r.abort("internetdisconnected"));
    await p.reload();
    await p.waitForFunction(() => window.BMAuth && window.BMAuth.user && window.BMAuth.user(), null, { timeout: 10000 }).catch(() => {}); await sleep(1200);
    await p.evaluate((tk) => {
      window.__habits = 0; window.__hook = 0; window.BMHabitsBeforeSignOut = () => { window.__habits++; return null; };
      BMAuth.beforeSignOut(() => { window.__hook++; });
      window.__out = BMAuth.signOut().then((x) => ({ x, token: !!localStorage.getItem(tk), user: !!BMAuth.user() }));
    }, TOKEN);
    await p.waitForSelector("dialog.mb-sheet[open] [data-act=out-anyway]", { timeout: 10000 }).catch(() => {});
    const asked = await p.$eval("dialog.mb-sheet[open]", (d) => d.innerText.replace(/\s+/g, " ")).catch(() => null);
    await p.click("dialog.mb-sheet[open] [data-act=out-anyway]", { timeout: 3000 }).catch(() => {});
    const r = await p.evaluate(() => Promise.race([window.__out, new Promise((res) => setTimeout(() => res("stalled"), 10000))]));
    const ls = await p.evaluate(() => Object.assign({}, localStorage)), ss = await p.evaluate(() => Object.keys(sessionStorage));
    const rows = JSON.parse(ls[QK] || "[]"), hooks = await p.evaluate(() => [window.__habits, window.__hook]);
    const reps = (await p.evaluate(() => window.__reports)).filter((x) => x[0] === "auth_member");
    ok(asked && asked.includes("1 result hasn\u2019t reached your profile yet."), "auth-member.js can't load: signing out still asks about this account's held-back save (" + asked + ")");
    ok(r && r.x && r.x.ok === true && !r.token && !r.user && !ls[TOKEN + "-code-verifier"], "auth-member.js can't load: signing out removes the session (" + JSON.stringify(r) + ")");
    ok(hooks[0] === 1 && hooks[1] === 1, "auth-member.js can't load: Habits' step and the beforeSignOut hook ran once each (" + hooks + ")");
    ok(!rows.some((x) => x.owner === UID) && !ls["bm.resume"] && !ls["bm.pendingDelete"] && !ls["bm.unblockAt." + UID],
      "auth-member.js can't load: this account's queue rows, resume note, pending deletes and retry time are gone (" + Object.keys(ls).join(", ") + ")");
    ok(!Object.keys(ls).some((k) => k.indexOf("bm.habits") === 0) && !ss.includes("bm.habitsOk." + UID) && !ss.includes("bm.charDraft." + UID) && ss.includes("bm.charDraft." + OTHER),
      "auth-member.js can't load: Habits keys and this account's character draft are gone (" + ss.join(", ") + ")");
    ok(reps.length === 1 && reps[0][1] && reps[0][1].stage === "load", "auth-member.js can't load: one BMReport('auth_member', { stage: 'load' }) for the page (" + JSON.stringify(reps) + ")");
    await b.close();
  }
  {   // its request never answers: signing out doesn't wait for it
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    await p.route("**/assets/js/auth-member.js*", () => {});   // never answered
    await p.goto(m.BASE + "/protein-calculator-1/", { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.BMAuth && window.BMAuth.user && window.BMAuth.user(), null, { timeout: 10000 }).catch(() => {});
    const r = await p.evaluate((tk) => { window.__hook = 0; BMAuth.beforeSignOut(() => { window.__hook++; });
      return Promise.race([BMAuth.signOut(), new Promise((res) => setTimeout(() => res("stalled"), 3000))])
        .then((x) => ({ x, hook: window.__hook, token: !!localStorage.getItem(tk), user: !!BMAuth.user() })); }, TOKEN);
    ok(r.x && r.x.ok === true && r.hook === 1 && !r.token && !r.user, "auth-member.js never answers: signOut resolves within 3 s, runs the hook and removes the session (" + JSON.stringify(r) + ")");
    await b.close();
  }
  {   // a load that never answers settles as failed after BM_MEMBER_WAIT: one report, and a later call asks again
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    await m.ctx.addInitScript(() => { window.BM_MEMBER_WAIT = 1500; window.__reports = []; window.BMReport = (n, d) => { window.__reports.push([n, d]); }; });
    const got = []; p.on("request", (r) => { if (MEMBER_JS.test(r.url())) got.push(r.url()); });
    let routed = 0; await p.route("**/assets/js/auth-member.js*", (r) => { if (++routed > 1) r.continue(); });   // the first request never answers
    await p.goto(m.BASE + "/protein-calculator-1/", { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.BMAuth && window.BMAuth.user && window.BMAuth.user(), null, { timeout: 10000 }).catch(() => {});
    await sleep(2500);
    const reps = (await p.evaluate(() => window.__reports)).filter((x) => x[0] === "auth_member");
    ok(got.length === 1 && reps.length === 1 && reps[0][1].stage === "load", "auth-member.js stalls: the load settles as failed after the wait, one report (" + got.length + " request, " + JSON.stringify(reps) + ")");
    await p.evaluate(() => BMAuth.unblockQueue("all")); await until(p, () => typeof window.BMAuthMember === "function");
    const reps2 = (await p.evaluate(() => window.__reports)).filter((x) => x[0] === "auth_member");
    ok(got.length === 2 && (await p.evaluate(() => typeof window.BMAuthMember === "function")) && reps2.length === 1, "auth-member.js stalls: a later call asks again and loads it, no second report (" + got.length + " requests, " + reps2.length + " report)");
    await b.close();
  }
  {   // its factory throws: a failed load (one report, nothing set), and a later call tries again
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: "empty" }); const p = m.page;
    await m.ctx.addInitScript(() => { window.__reports = []; window.BMReport = (n, d) => { window.__reports.push([n, d]); }; });
    await p.route("**/assets/js/auth-member.js*", (r) => r.fulfill({ status: 200, contentType: "application/javascript", body:
      "window.__calls = 0; window.BMAuthMember = function () { if (++window.__calls === 1) throw new Error('boom');" +
      " return { askConsent: function () { return Promise.resolve(false); }, clearBlocked: function () { return 0; }, unblockQueue: function () { return Promise.resolve({ saved: 0 }); }," +
      " unblockDue: function () { return false; }, blockedCounts: function () { return { limit: 7, consent: 0 }; } }; };" }));
    await p.goto(m.BASE + "/protein-calculator-1/");
    await p.waitForFunction(() => window.BMAuth && window.BMAuth.user && window.BMAuth.user(), null, { timeout: 10000 }).catch(() => {}); await until(p, () => window.__calls >= 1); await sleep(1500);
    const r1 = await p.evaluate(() => ({ calls: window.__calls, reps: window.__reports.filter((x) => x[0] === "auth_member") }));
    ok(r1.reps.length === 1 && r1.reps[0][1].stage === "load", "auth-member.js's factory throws: counted as a failed load, one report (" + JSON.stringify(r1) + ")");
    if (r1.calls < 2) { await p.evaluate(() => BMAuth.unblockQueue("all")); await sleep(300); }   // the page's own sign-in steps may have asked again already
    const r2 = await p.evaluate(() => ({ calls: window.__calls, reps: window.__reports.filter((x) => x[0] === "auth_member").length, blocked: BMAuth.blocked() }));
    ok(r2.calls === 2 && r2.reps === 1 && r2.blocked.limit === 7, "auth-member.js's factory throws: a later call tries again and works, no second report (" + JSON.stringify(r2) + ")");
    await b.close();
  }
  {   // a save refused for consent while auth-member.js is still on its way: held back at once, never 'Couldn't save'
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: seedRows(3), consent: false }); const p = m.page;
    await p.route("**/assets/js/auth-member.js*", () => {});   // never answered (so the page's load event never comes)
    await p.goto(m.BASE + "/protein-calculator-1/", { waitUntil: "domcontentloaded" }); await sleep(1500); await p.fill("#weight", "187"); await p.click("#form button[type=submit]");
    await p.waitForSelector(".bm-save [data-act=save]", { timeout: 10000 }).catch(() => {}); await sleep(300); await p.click(".bm-save [data-act=save]");
    await p.waitForSelector(SHEET, { timeout: 5000 }).catch(() => {}); await p.click(SHEET + ' [data-hc="later"]').catch(() => {});
    const seen = []; const t0 = Date.now();
    while (Date.now() - t0 < 2000) { const t = await cardText(p).catch(() => ""); if (seen[seen.length - 1] !== t) seen.push(t); await sleep(50); }
    const loaded = await p.evaluate(() => typeof window.BMAuthMember === "function");
    ok(!loaded && seen.every((t) => !/Couldn.t save/.test(t)) && seen[seen.length - 1].includes(CONSENT_COPY), "consent refusal before auth-member.js arrives: held back at once (" + seen.join(" > ") + ", loaded: " + loaded + ")");
    await b.close();
  }
}
