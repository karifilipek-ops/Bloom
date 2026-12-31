// node start.js -> signed out on the Weight example: Start tracking free -> sign-in (simulated) -> first weigh-in sheet
// for an empty account; sample data never imported; cancelling the sheet leaves the same view; Maybe later restores
const { chromium } = require("playwright"); const { member } = require("./members-harness");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
(async () => {
  const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, signedIn: false, seed: "empty" }); const p = m.page;
  await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
  await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2200);
  const before = await p.textContent("#tracker"); const y0 = await p.evaluate(() => scrollY);
  await p.click("[data-act=start]"); await sleep(900);
  ok(await p.locator("dialog.mb-sheet[open]").count() === 1 && await p.locator("dialog.mb-sheet[open] .mb-x").count() === 1, "Start tracking free: the sheet, with a clear close button");
  await p.click("dialog.mb-sheet[open] .mb-x"); await sleep(900);
  ok(!(await p.locator("dialog.mb-sheet[open]").count()) && (await p.textContent("#tracker")) === before && (await p.evaluate(() => scrollY)) === y0, "closing it: the same view, same place");
  await p.click("[data-act=start]"); await sleep(900);
  await p.click("dialog.mb-sheet[open] .bm-google"); await sleep(3500);
  ok(await p.locator("dialog.mb-sheet[open] form").count() === 1 && /first|weigh/i.test(await p.textContent("dialog.mb-sheet[open]")), "signed in with no weigh-ins: lands in the first weigh-in sheet");
  ok(m.db.weight_log.length === 0, "the example's sample weigh-ins were not imported (" + m.db.weight_log.length + " rows)");
  const ruler = await p.evaluate(() => { const r = document.querySelector("dialog.mb-sheet[open] .mb-ruler [role=slider]"); return r ? [r.getBoundingClientRect().height, r.getAttribute("aria-valuetext")] : [0]; });
  ok(ruler[0] >= 56 && /not set yet$/.test(ruler[1]), "the weight ruler, on a suggestion that doesn't count yet (" + ruler.join(" px, ") + ")");
  await p.click("dialog.mb-sheet[open] .mb-x"); await sleep(900);
  ok(!(await p.locator("dialog.mb-sheet[open]").count()) && m.db.weight_log.length === 0, "cancelling the first weigh-in: nothing saved, back on the tracker");
  ok(!m.errors.length, "no page errors " + m.errors.join("; "));
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; await b.close();
})();
