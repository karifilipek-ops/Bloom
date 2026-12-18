// Members beta: two continuous saves (TDEE, Protein) from a signed-out result through a simulated sign-in return to
// Profile, Saved results and a reload. Simulated login: the provider redirect is answered locally; no real service.
// Also writes screencast frames to ./rec/ (run from a scratch folder). Run: node tests/members-saves.browser.js
// node saves.js -> two continuous runs (TDEE, Protein): result, Save sheet, sign-in return (simulated), confirmation,
// Profile, Saved results, reload. Checks value, units, pace and one saved record per run. Records each as a video.
const { chromium } = require("playwright"); const { member } = require("./members-harness"); const fs = require("fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  await setup(p); await sleep(1300);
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
  await p.click(".bm-save a:has-text('View in your profile')"); await sleep(2600);
  ok(new URL(p.url()).pathname === "/profile/", name + ": the real View button opens Profile");
  const prof = await p.textContent("#profile"); console.log("    profile:", prof.slice(0, 220));
  ok(prof.includes(shown.value) && new RegExp(unit).test(prof), name + ": Profile shows " + shown.value + " " + unit);
  if (shown.pace) {   // the goal column shows the number; the pace it was saved at stays with the result in History
    await p.goto(m.BASE + "/profile/"); await sleep(2400); const gt = await p.textContent("#profile"); console.log("    profile again:", gt.slice(0, 200));
    ok(gt.includes(shown.value), name + ": Profile (next visit) shows " + shown.value);
    await p.goto(m.BASE + "/profile/?view=results"); await sleep(2000); await p.click("#profile [data-res]"); await sleep(800);
    const sh = await p.textContent("dialog.mb-sheet[open]"); console.log("    history:", sh.replace(/\s+/g, " ").slice(0, 160));
    ok(sh.includes(shown.value) && sh.includes(shown.pace), name + ": History keeps " + shown.value + " at the " + shown.pace + " pace");
    await p.keyboard.press("Escape"); await sleep(400);
  }
  await p.goto(m.BASE + "/profile/?view=results"); await sleep(2000);
  ok((await p.textContent("#profile")).includes(shown.value), name + ": Saved results lists it");
  await p.reload(); await sleep(2400);
  ok((await p.textContent("#profile")).includes(shown.value) && m.db.saved_results.filter((r) => r.calculator === calc).length === 1, name + ": after reload, still " + shown.value + " and still one record");
  await sleep(600); await cdp.send("Page.stopScreencast");
  if (process.env.REC) fs.mkdirSync("rec/" + name, { recursive: true }); let list = "";
  if (process.env.REC) frames.forEach((f, i) => { const n = `${name}/f${String(i).padStart(5, "0")}.jpg`; fs.writeFileSync("rec/" + n, Buffer.from(f.d, "base64")); const dur = i + 1 < frames.length ? frames[i + 1].t - f.t : 0.5; list += `file '${n}'\nduration ${Math.max(0.001, dur).toFixed(4)}\n`; });
  if (process.env.REC) fs.writeFileSync(`rec/${name}.txt`, list);
  ok(!m.errors.length, name + ": no page errors " + m.errors.join("; "));
  await b.close();
}
(async () => {
  await run("save-tdee", "/calorie-calculator-tdee/", async (p) => {
    await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1400);
    const fast = p.locator("#g-pace button").last(); if (await fast.count()) await fast.click();
  }, async (p) => ({ value: (await p.textContent("#g-cal")).trim(), pace: (await p.textContent("#g-rate")).trim(), paceKey: "pace" }), "tdee", "cal");
  await run("save-protein", "/protein-calculator-1/", async (p) => { await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); },
    async (p) => ({ value: (await p.textContent("#r-opt")).trim() }), "protein", "g");
  // TDEE after the return: a real change offers Update (and putting it back says saved again); a failed save on the
  // return never looks saved, and Try again saves it once
  {
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", fail: { "saved_results:POST": 1 } }); const p = m.page;
    await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1500); await p.fill("#weight", "193"); await p.click("#form button[type=submit]"); await sleep(1300);
    await p.locator("#g-pace button").last().click(); await sleep(400);
    await p.click(".bm-save [data-act=save]"); await sleep(1000); await p.click("dialog.mb-sheet[open] .bm-google");
    const seen = new Set(); const t0 = Date.now();
    while (Date.now() - t0 < 3500) { try { seen.add(await p.evaluate(() => document.querySelector(".bm-save").innerText.replace(/\s+/g, " ").trim())); } catch (e) {} await sleep(100); }
    ok([...seen].every((t) => !/goal saved/i.test(t)) && /Couldn.t save just now/.test([...seen].pop()), "failed save on the return: never shown as saved (" + [...seen].pop() + ")");
    ok(m.db.saved_results.length === 0, "failed save: nothing in the account yet");
    await p.click(".bm-save [data-act=save]"); await sleep(1500);
    ok(/Calorie goal saved/.test(await p.textContent(".bm-save")) && m.db.saved_results.filter((r) => r.calculator === "tdee").length === 1, "Try again: saved once (" + (await p.textContent(".bm-save")).trim() + ", " + m.db.saved_results.length + ")");
    await p.locator("#g-pace button").first().click(); await sleep(500);
    ok(/still has the goal you saved before/.test(await p.textContent(".bm-save")) && /Update my calorie goal/i.test(await p.textContent(".bm-save")), "a real change (Slow pace): Update is offered");
    await p.locator("#g-pace button").last().click(); await sleep(500);
    ok(/Calorie goal saved/.test(await p.textContent(".bm-save")), "back to the saved pace: saved again, no Update");
    await p.locator("#g-pace button").first().click(); await sleep(400);
    await p.click(".bm-save [data-act=update]"); await p.click(".bm-save [data-act=update]").catch(() => {}); await sleep(1500);
    const rows = m.db.saved_results.filter((r) => r.calculator === "tdee");
    ok(rows.length === 1 && rows[0].inputs["g-slider"] !== 1 && /Calorie goal saved/.test(await p.textContent(".bm-save")), "Update (double tap): one record, the new pace (" + rows.length + ")");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await b.close();
  }
  // Inside Instagram's browser (no Google): Save, sign in with a 6-digit email code, and the same tab shows it saved.
  // (Pending X6: once the health consent sheet exists, a new account answers it here before the upload.)
  {
    const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0.0 (iPhone14,2; iOS 17_5; en_US)";
    const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty", ua: IG }); const p = m.page;
    await p.route("https://bmreview.supabase.co/auth/v1/verify**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m.session) }));
    await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1500); await p.fill("#weight", "187"); await p.click("#form button[type=submit]"); await sleep(1300);
    await p.click(".bm-save [data-act=save]"); await sleep(1000);
    ok(!(await p.$("dialog.mb-sheet[open] .bm-google")) && !!(await p.$("dialog.mb-sheet[open] input[type=email]")), "in-app: the sheet offers the email code, not Google");
    await p.fill("dialog.mb-sheet[open] input[type=email]", "reel.viewer@example.com"); await p.click('dialog.mb-sheet[open] [data-si="send"]');
    await p.waitForSelector("dialog.mb-sheet[open] input[autocomplete=one-time-code]");
    await p.fill("dialog.mb-sheet[open] input[autocomplete=one-time-code]", "123456"); await p.click('dialog.mb-sheet[open] [data-si="verify"]');
    await p.waitForFunction(() => /Protein goal saved/.test(document.querySelector(".bm-save").innerText), null, { timeout: 10000 }).catch(() => {});
    ok(/Protein goal saved/.test(await p.textContent(".bm-save")) && m.db.saved_results.filter((r) => r.calculator === "protein").length === 1, "in-app: after the code, 'Protein goal saved' in the same tab and one saved record (" + (await p.textContent(".bm-save")).trim() + ")");
    ok(!m.errors.length, "in-app: no page errors " + m.errors.join("; "));
    await b.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
