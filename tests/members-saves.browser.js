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
  await p.click("dialog.mb-sheet[open] .bm-google"); await sleep(3500);
  const rows = m.db.saved_results.filter((r) => r.calculator === calc);
  ok(rows.length === 1, name + ": signed in, one saved record (" + rows.length + ")");
  const saved = rows[0] || {}; console.log("    inputs:", JSON.stringify(saved.inputs), "| shown pace:", shown.pace);
  ok(/saved/i.test(await p.textContent(".bm-save")), name + ": the result says it's saved");
  await p.goto(m.BASE + "/profile/"); await sleep(2600);
  const prof = await p.textContent("#profile"); console.log("    profile:", prof.slice(0, 220));
  ok(prof.includes(shown.value) && new RegExp(unit).test(prof), name + ": Profile shows " + shown.value + " " + unit);
  if (shown.pace) { await p.goto(m.BASE + "/profile/"); await sleep(2400); const gt = await p.textContent("#profile"); console.log("    profile again:", gt.slice(0, 200)); ok(gt.includes(shown.pace) && gt.includes(shown.value), name + ": Profile (next visit) shows " + shown.value + " at the " + shown.pace + " pace"); }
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
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
