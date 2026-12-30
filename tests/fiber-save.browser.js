// The Fiber Calculator's Save to profile. Its sex, height and activity aren't plain form fields, so it hands over its own
// calculation (window.BMSaveSource in fiber.js) and refills itself after a sign-in that left the page. Simulated sign-in
// and database (members-harness.js); no real service. Run: node tests/fiber-save.browser.js
const { chromium } = require("playwright"); const { member } = require("./members-harness");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const until = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => {});
const cardHas = (p, src) => until(p, (s) => { const c = document.querySelector(".bm-save"); return !!c && new RegExp(s, "i").test(c.innerText); }, src);
const text = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, " ").trim() : ""; }, sel);
const target = (p) => p.evaluate(() => { window.Bloom.finishCount(); return document.getElementById("r-target").textContent; });
const form = (p) => p.evaluate(() => ({ kcal: document.getElementById("kcal").value, mode: document.querySelector('[data-name="mode"]').dataset.value, units: document.querySelector('[data-name="units"]').dataset.value,
  sex: document.getElementById("sex").dataset.value, age: document.getElementById("age").value, weight: document.getElementById("weight").value, height: document.getElementById("height").textContent,
  act: [...document.querySelectorAll("#activity button")].findIndex((b) => b.getAttribute("aria-checked") === "true") }));
const SHOTS = process.env.SHOTS;                          // a folder: also takes screenshots there
(async () => {
  const b = await chromium.launch();
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: SHOTS + "/" + n + ".png" }); };
  // each mode, signed out: calculate, Save, sign in (the page leaves and comes back), saved once with what was shown
  const RUNS = [
    { name: "enter calories", act: async (p) => { await p.fill("#kcal", "2500"); }, want: { mode: "enter", kcal: 2500 }, range: true },
    { name: "at the adult minimum", act: async (p) => { await p.fill("#kcal", "1500"); }, want: { mode: "enter", kcal: 1500 }, range: false },
    { name: "estimate, metric", act: async (p) => { await p.click('[data-name="mode"] [data-value="estimate"]'); await p.click('[data-name="units"] [data-value="metric"]'); await p.click('#sex [data-value="female"]');
      await p.fill("#age", "41"); await p.fill("#weight", "70.5"); await p.click(".fb-hb[data-dir='1']"); await p.click("#activity button >> nth=2"); },
      want: { mode: "estimate", sex: "female", age: 41, units: "metric", weight: 70.5, height: 163, activity: "moderate" }, range: true }
  ];
  await Promise.all(RUNS.map(async (r) => {
    const m = await member(b, { width: 390, height: 844, dpr: 2, signedIn: false, seed: "empty" }), p = m.page, errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await m.ctx.route("**/auth/v1/authorize**", (q) => { const u = new URL(q.request().url()); q.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await p.goto(m.BASE + "/fiber-calculator/"); await p.waitForTimeout(1500); await r.act(p);
    await p.click("#form [type=submit]"); await cardHas(p, "Save my fiber target");
    const shown = await target(p), before = await form(p), slug = r.name.replace(/\W+/g, "-");
    ok(/Save my fiber target/i.test(await text(p, ".bm-save")), r.name + ": the result (" + shown + " g) offers to save it");
    await p.evaluate(() => document.querySelector(".bm-save").scrollIntoView({ block: "center" })); await p.waitForTimeout(900); await shot(p, slug + "-card");
    await p.click(".bm-save [data-act=save]"); await p.waitForSelector("dialog.mb-sheet[open] .bm-chip", { timeout: 10000 }); await p.waitForTimeout(500); await shot(p, slug + "-sheet");
    ok((await text(p, "dialog.mb-sheet[open] .bm-chip")).includes(shown + " g / day"), r.name + ": the sign-in sheet shows the same target");
    await p.click("dialog.mb-sheet[open] .bm-google"); await cardHas(p, "Fiber target saved"); await p.waitForTimeout(500); await shot(p, slug + "-saved");
    ok(/Fiber target saved/i.test(await text(p, ".bm-save")), r.name + ": back from signing in, it is saved");
    const after = await form(p);
    ok(JSON.stringify(after) === JSON.stringify(before), r.name + ": and every answer is back as it was " + JSON.stringify(after));
    ok((await target(p)) === shown, r.name + ": with the same target");
    const rows = m.db.saved_results.filter((x) => x.calculator === "fiber"), row = rows[0] || { inputs: {}, results: {} };
    ok(rows.length === 1, r.name + ": one saved record (" + rows.length + ")");
    ok(Object.keys(r.want).every((k) => row.inputs[k] === r.want[k]), r.name + ": saved with its answers " + JSON.stringify(row.inputs));
    ok(row.results.r_target === shown && !!row.results.r_range === r.range, r.name + ": and its result " + JSON.stringify(row.results));
    await p.click(".bm-save a:has-text('View in your profile')"); await p.waitForURL("**/profile/", { timeout: 10000 }).catch(() => {});
    await until(p, () => !!document.querySelector('#profile [data-hl="results"]')); await p.waitForTimeout(700); await shot(p, slug + "-profile");
    ok(await p.locator('#profile [data-hl="results"]').count() === 1, r.name + ": Profile points at the saved results");
    await p.goto(m.BASE + "/profile/?view=results"); await until(p, () => /Fiber target/i.test(document.querySelector("#profile").innerText)); await p.waitForTimeout(500); await shot(p, slug + "-results");
    const list = await text(p, "#profile"); ok(/Fiber target/i.test(list) && list.includes(shown), r.name + ": Saved results lists it");
    await p.click("#profile [data-res]"); await p.waitForSelector("dialog.mb-sheet[open]"); await p.waitForTimeout(600); await shot(p, slug + "-detail");
    const d = await text(p, "dialog.mb-sheet[open]"); ok(d.includes(shown) && (r.range ? d.includes(row.results.r_range) : /adult minimum/i.test(d)), r.name + ": its details: " + d.slice(0, 160));
    ok(!errors.length, r.name + ": no page errors " + errors.join("; ")); await m.ctx.close();
  }));
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
