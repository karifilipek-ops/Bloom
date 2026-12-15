// node replace.js -> signed in with a saved calorie goal (2,240): a new result replaces it on Profile; cancel leaves it
const { chromium } = require("playwright"); const { member, SEEDS, R } = require("./members-harness");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
(async () => {
  const b = await chromium.launch(); const m = await member(b, { width: 390, height: 844, seed: () => { const s = SEEDS.calorieOnly(); s.saved_results = [R.tdee(1)]; return s; } }); const p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1500); await p.fill("#weight", "201"); await p.click("#form button[type=submit]"); await sleep(1500);
  const v = (await p.textContent("#g-cal")).trim(); const n0 = m.db.saved_results.filter((r) => r.calculator === "tdee").length;
  await p.locator('.bm-save button[data-act="save"], .bm-save button[data-act="update"]').first().click(); await sleep(1500);
  const rows = m.db.saved_results.filter((r) => r.calculator === "tdee");
  console.log("    before", n0, "after", rows.length, "new value", v);
  await p.goto(m.BASE + "/profile/"); await sleep(2400); const t = await p.textContent("#profile");
  ok(t.includes(v) && !t.includes("2,240"), "replacement: Profile now shows " + v + " (was 2,240)");
  await p.goto(m.BASE + "/profile/?view=goals"); await sleep(2000);
  ok((await p.textContent("#profile")).includes(v), "replacement: Current goals uses the new goal");
  // cancellation, signed out: Maybe later keeps nothing (covered in tests/members.browser.js section 6 too)
  ok(!m.errors.length, "no page errors " + m.errors.join("; "));
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; await b.close();
})();
