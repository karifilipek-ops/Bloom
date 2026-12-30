// node tests/weight-prefill.browser.js -> a signed-in member's body-weight fields start at their latest weigh-in.
// Body weight only (never 1RM's weight lifted, a goal or the trend), in the calculator's units,
// never over anything typed or restored, never written to the log, and gone when the account signs out or changes.
const { chromium } = require("playwright"); const { member, SEEDS, day } = require("./members-harness");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
// The Creatine calculator was retired (main, PR #9, 2026-12-21): its three single-page checks below now run on the
// Diet length calculator, another body-weight calculator. The Strength Standards calculator joined 1-Rep Max (main,
// 2026-12-23): its bodyweight field is now 1RM's (#bw, in the strength-level step), and its two stepper checks run on the
// TDEE and Diet length calculators, whose weight fields have steppers.
const LB = 2.2046226218, r1 = (x) => String(Math.round(x * 10) / 10);
const BODY = [["/calorie-calculator-tdee/", "weight"], ["/protein-calculator-1/", "weight"], ["/how-long-should-i-diet-calculator/", "weight"],
  ["/muscle-gain-potential-calculator/", "weight"], ["/1-rep-max-calculator/", "bw"], ["/vo2-max-calculator/", "weight"]];
const latest = (db) => db.weight_log.slice().sort((a, b) => (a.logged_on < b.logged_on ? 1 : -1))[0];
const unit = (p, v) => p.$eval('.seg[data-name="units"] button[data-value="' + v + '"]', (b) => b.click());   // the units may sit in a later step
const val = (p, id) => p.$eval("#" + id, (e) => e.value);
const writes = (m) => m.log.filter((l) => /weight_log/.test(l.path) && l.m !== "GET" && l.m !== "HEAD");
const reads = (m) => m.log.filter((l) => /weight_log/.test(l.path) && l.m === "GET");
const wl = (k, weight, unit, edited) => ({ id: "x" + k, user_id: "U", logged_on: day(k), weight, unit: unit || "lb", note: null, tags: [], updated_at: edited || new Date().toISOString() });
const seedWith = (rows) => () => { const s = SEEDS.empty(); s.weight_log = rows; return s; };
const B_ID = "99999999-8888-7777-6666-555555555555";

(async () => {
  const b = await chromium.launch();

  console.log("1. every body-weight calculator, lb");
  let m = await member(b, { seed: "established" }); let p = m.page; const want = r1(latest(m.db).weight);
  for (const [path, id] of BODY) { await p.goto(m.BASE + path); await sleep(1600); ok((await val(p, id)) === want, path + " #" + id + " = " + want + " (got " + (await val(p, id)) + ")"); }
  await p.goto(m.BASE + "/how-long-should-i-diet-calculator/"); await sleep(1600);
  ok((await val(p, "goal")) === "15", "diet length: the goal body fat keeps its default");
  await p.goto(m.BASE + "/1-rep-max-calculator/"); await sleep(1600);
  ok((await val(p, "weight")) === "", "1RM: \"Weight lifted\" stays empty");
  await p.evaluate(() => { document.querySelector('[data-name=lift] [data-value=bench]').click(); document.querySelector('#set-dial [data-part=number]').click(); }); await p.click("#form [type=submit]"); await sleep(400);
  ok(await p.evaluate((w) => document.querySelector("#you-dial [data-part=weight]").getAttribute("aria-valuetext") === w + " lb", want), "1RM: the bodyweight ruler stands on it"); ok(await p.isVisible(".bm-bwfrom"), "with the line that says where it's from");
  await p.click('#you-dial [data-part="w+"]'); await sleep(100); ok(await p.locator(".bm-bwfrom").count() === 0, "and the line goes once it is changed");
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600);
  ok(await p.$eval("#weight", (e) => e.placeholder === "e.g. 175" && !e.readOnly && !e.disabled), "the field keeps its placeholder and stays editable");
  await p.fill("#weight", "199"); await p.click("#form button[type=submit]"); await sleep(1300);
  await p.locator('.bm-save button[data-act="save"]').first().click().catch(() => {}); await sleep(1300);
  ok(writes(m).length === 0 && latest(m.db).weight === +want, "calculating and saving with an edited weight never writes to the weight log");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();

  console.log("2. the latest weigh-in by date (not the latest edit, the trend or the goal); an updated weigh-in");
  m = await member(b, { seed: seedWith([wl(5, 210.4), wl(0, 200.2, "lb", "2026-01-01T00:00:00Z"), wl(1, 201.4)]) }); p = m.page;
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600);
  ok((await val(p, "weight")) === "200.2", "today's 200.2, not yesterday's later edit (got " + (await val(p, "weight")) + ")");
  m.db.weight_log.find((r) => r.logged_on === day(0)).weight = 199.6;
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600);
  ok((await val(p, "weight")) === "199.6", "after editing today's weigh-in: 199.6");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();

  console.log("3. units: kg, switching, a weigh-in logged in kg");
  m = await member(b, { seed: "established" }); p = m.page; const w = latest(m.db).weight;
  await p.goto(m.BASE + "/"); await p.evaluate(() => localStorage.setItem("bloom.seg.units", "metric"));
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600);
  ok((await val(p, "weight")) === r1(w / LB), "kg selected: " + r1(w / LB) + " kg (got " + (await val(p, "weight")) + ")");
  await unit(p, "imperial"); await sleep(100);
  ok((await val(p, "weight")) === r1(w), "switch to lb: back to exactly " + r1(w));
  await unit(p, "metric"); await sleep(100);
  ok((await val(p, "weight")) === r1(w / LB), "and to kg again: " + r1(w / LB));
  await p.fill("#weight", "90"); await unit(p, "imperial"); await sleep(100);
  ok((await val(p, "weight")) === r1(90 * LB), "a typed weight converts with the units, like any typed number (main's calc.js, 2026-12-23): " + r1(90 * LB) + " (got " + (await val(p, "weight")) + ")");
  await m.ctx.close();
  m = await member(b, { seed: seedWith([wl(2, 95.1, "kg"), wl(0, 93.4, "kg")]) }); p = m.page;
  await p.goto(m.BASE + "/vo2-max-calculator/"); await sleep(1600);
  ok((await val(p, "weight")) === r1(93.4 * LB), "93.4 kg weigh-in, lb selected: " + r1(93.4 * LB) + " lb (got " + (await val(p, "weight")) + ")");
  await unit(p, "metric"); await sleep(100);
  ok((await val(p, "weight")) === "93.4", "kg selected: exactly 93.4");
  await m.ctx.close();

  console.log("4. never over what the person entered, also while the account is loading");
  m = await member(b, { seed: "established" }); p = m.page;
  await p.route("**/rest/v1/weight_log*", async (r) => { if (r.request().method() === "GET") await sleep(1500); await r.fallback(); });
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(400); await p.fill("#weight", "188"); await sleep(3200);
  ok((await val(p, "weight")) === "188", "typed while loading: 188 stays");
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(400); await p.fill("#weight", "1"); await p.fill("#weight", ""); await sleep(3200);
  ok((await val(p, "weight")) === "", "typed and cleared while loading: stays empty");
  await p.goto(m.BASE + "/how-long-should-i-diet-calculator/"); await sleep(400); await p.focus("#weight"); await sleep(3200);
  ok((await val(p, "weight")) === "", "the field in use (focused) when the weigh-in arrives: left alone");
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(400); await p.click('.stepper .st-b[data-dir="1"]').catch(() => {}); const stepped = await val(p, "weight"); await sleep(3200);
  ok(stepped === "" || (await val(p, "weight")) === stepped, "a stepper tap while loading is kept (" + stepped + ")");
  await p.unroute("**/rest/v1/weight_log*");
  await p.goto(m.BASE + "/"); await p.evaluate((pg) => localStorage.setItem("bm.resume", JSON.stringify({ page: pg, t: Date.now(), cid: "c-resume", at: new Date().toISOString(), queued: false, inputs: { units: "imperial", weight: 177 } })), "/protein-calculator-1/");
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(2200);
  ok((await val(p, "weight")) === "177", "inputs restored after sign-in (177) are kept");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();

  console.log("5. signed out, no weigh-ins, not in the beta: as before");
  m = await member(b, { seed: "established", signedIn: false }); p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1800);
  ok((await val(p, "weight")) === "" && reads(m).length === 0, "signed out: empty, the log isn't read");
  await m.ctx.close();
  m = await member(b, { seed: "empty" }); p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1800);
  ok((await val(p, "weight")) === "", "a member with no weigh-ins: empty");
  await m.ctx.close();
  m = await member(b, { seed: "established", member: false }); p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1800);
  ok((await val(p, "weight")) === "" && reads(m).length === 0, "signed in, not invited: empty, the log isn't read");
  await m.ctx.close();

  console.log("6. signing out and switching accounts");
  m = await member(b, { seed: "established" }); p = m.page;
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600); ok((await val(p, "weight")) === want, "signed in: " + want);
  await p.evaluate(() => window.BMAuth.signOut()); await sleep(800);
  ok((await val(p, "weight")) === "", "signed out on the page: the weigh-in is cleared");
  await m.signInAs("11111111-2222-3333-4444-555555555555", "member@example.com");
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600); await p.click("#form button[type=submit]"); await sleep(800);
  await p.evaluate(() => window.BMAuth.signOut()); await sleep(800);
  ok((await val(p, "weight")) === "", "signed out after calculating with it: cleared too");
  await m.signInAs("11111111-2222-3333-4444-555555555555", "member@example.com");
  await p.goto(m.BASE + "/how-long-should-i-diet-calculator/"); await sleep(1600); await p.fill("#weight", "190");
  await p.evaluate(() => window.BMAuth.signOut()); await sleep(800);
  ok((await val(p, "weight")) === "190", "a typed weight stays after signing out (as before)");
  m.invite(B_ID); await m.signInAs(B_ID, "b@example.com", seedWith([wl(0, 150.2)]));
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600);
  ok((await val(p, "weight")) === "150.2", "another member on this device: their own 150.2 (got " + (await val(p, "weight")) + ")");
  m.invite("77777777-8888-7777-6666-555555555555"); await p.evaluate(() => window.BMAuth.signOut()); await sleep(600);
  await m.signInAs("77777777-8888-7777-6666-555555555555", "c@example.com");
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600);
  ok((await val(p, "weight")) === "", "a member with no weigh-ins after them: empty, nobody else's");
  await m.ctx.close();
  m = await member(b, { seed: "established" }); p = m.page;
  await p.route("**/rest/v1/weight_log*", async (r) => { if (r.request().method() === "GET") await sleep(1800); await r.fallback(); });
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1100); await p.evaluate(() => window.BMAuth.signOut()); await sleep(2600);
  ok((await val(p, "weight")) === "", "signed out while the weigh-in was on its way: it never lands");
  await p.unroute("**/rest/v1/weight_log*"); await m.ctx.close();
  m = await member(b, { seed: "established" }); p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600);
  await p.goto(m.BASE + "/profile/"); await sleep(1600); await p.evaluate(() => window.BMAuth.signOut()); await sleep(800);
  await p.goBack(); await sleep(1600);
  ok((await val(p, "weight")) === "", "signed out on Profile, then Back: no weigh-in on the calculator");
  await m.signInAs("11111111-2222-3333-4444-555555555555", "member@example.com");
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600); await p.goto(m.BASE + "/profile/"); await sleep(1400); await p.goBack(); await sleep(1600);
  ok((await val(p, "weight")) === want, "still signed in, Back to the calculator: " + want);
  const kept = async (pg, path) => pg.evaluate((k) => { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return "bad"; } }, "bm.answers:" + path);
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600); await p.goto(m.BASE + "/profile/"); await sleep(1200);
  const k1 = await kept(p, "/calorie-calculator-tdee/");
  ok(!!k1 && typeof k1.fields === "object" && !("weight" in k1.fields), "leaving with the untouched weigh-in: the answers kept in the tab leave it out (" + JSON.stringify(k1 && k1.fields) + ")");
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600); await p.fill("#weight", "201"); await p.goto(m.BASE + "/profile/"); await sleep(1200);
  const k2 = await kept(p, "/calorie-calculator-tdee/");
  ok(!!k2 && k2.fields && k2.fields.weight === "201", "a weight the member typed is kept for Back as before (" + JSON.stringify(k2 && k2.fields) + ")");
  await p.goto(m.BASE + "/muscle-gain-potential-calculator/"); await sleep(1600);
  const mgHeld = await val(p, "weight");
  await p.evaluate(() => { const a = document.querySelector("a.next-card[data-carry]"); a.addEventListener("click", (e) => e.preventDefault(), { once: true }); a.click(); });
  const carried = await p.evaluate(() => { try { return JSON.parse(sessionStorage.getItem("bm.carry") || "null"); } catch (e) { return "bad"; } });
  ok(mgHeld === want && !!carried && carried.fields && !("weight" in carried.fields), "Next up carries the answers but not the untouched weigh-in (" + JSON.stringify(carried && carried.fields) + ")");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();

  console.log("7. the age cut-off (30 days) and the 'From your … weigh-in' line");
  const AXE = require("fs").readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  const label = (k) => { const d = new Date(); d.setDate(d.getDate() - k); d.setHours(12); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };   // month and day: the hint covers 30 days at most
  const hint = (p, id) => p.evaluate((id) => { const el = document.getElementById(id), d = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean), h = document.querySelector(".bm-bwfrom");
    return { n: document.querySelectorAll(".bm-bwfrom").length, text: h ? h.textContent : null, linked: !!h && d.includes(h.id) && document.getElementById(h.id) === h, dangling: d.filter((x) => !document.getElementById(x)).length, field: !!h && !!h.closest(".field") && h.closest(".field").contains(el) }; }, id);
  m = await member(b, { seed: seedWith([wl(31, 212.6), wl(40, 214.0)]) }); p = m.page;
  for (const [path, id] of [["/calorie-calculator-tdee/", "weight"], ["/1-rep-max-calculator/", "bw"], ["/vo2-max-calculator/", "weight"]]) {
    await p.goto(m.BASE + path); await sleep(1600);
    const h = await hint(p, id);
    ok((await val(p, id)) === "" && h.n === 0, path + ": latest weigh-in 31 days old: empty, no line (got '" + (await val(p, id)) + "', " + h.n + " lines)");
  }
  ok(reads(m).length > 0, "the log was read (the field is empty because of the age, not because nothing ran)");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();
  m = await member(b, { seed: seedWith([wl(29, 208.8), wl(31, 212.6)]) }); p = m.page;
  await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1600);
  let h = await hint(p, "weight");
  ok((await val(p, "weight")) === "208.8", "latest weigh-in 29 days old: 208.8 (got " + (await val(p, "weight")) + ")");
  ok(h.n === 1 && h.text === "From your " + label(29) + " weigh-in", "the line under the field: '" + h.text + "' (want 'From your " + label(29) + " weigh-in')");
  ok(h.linked && h.dangling === 0 && h.field, "the field's aria-describedby points to the line, which sits in the field's own group");
  await p.addScriptTag({ content: AXE });
  const ax = await p.evaluate(async () => { if (!document.querySelector(".bm-bwfrom")) return { v: -1, pass: 0, missing: true }; const r = await window.axe.run(document.querySelector(".bm-bwfrom"), { runOnly: { type: "rule", values: ["color-contrast"] } });
    return { v: r.violations.length, pass: r.passes.reduce((n, x) => n + x.nodes.length, 0), inc: r.incomplete.length, color: getComputedStyle(document.querySelector(".bm-bwfrom")).color }; });
  ok(ax.v === 0 && ax.pass > 0, "axe: the line passes color-contrast (" + JSON.stringify(ax) + ")");
  await unit(p, "metric"); await sleep(100); h = await hint(p, "weight");
  ok((await val(p, "weight")) === r1(208.8 / LB) && h.n === 1 && h.linked, "switching to kg: the value follows and the line stays");
  await unit(p, "imperial"); await sleep(100);
  await p.focus("#weight"); await p.keyboard.press("Backspace"); await sleep(100); h = await hint(p, "weight");
  ok(h.n === 0 && h.dangling === 0 && (await p.$eval("#weight", (e) => e.getAttribute("aria-describedby"))) === null, "the first edit removes the line and its aria-describedby");
  await p.keyboard.type("5"); await sleep(100);
  ok((await hint(p, "weight")).n === 0, "typing more: no line comes back");
  await p.goto(m.BASE + "/muscle-gain-potential-calculator/"); await sleep(1600); h = await hint(p, "weight");
  ok((await val(p, "weight")) === "208.8" && h.n === 1 && h.linked && h.field, "a field without a stepper (muscle gain) gets the line too");
  await p.goto(m.BASE + "/how-long-should-i-diet-calculator/"); await sleep(1600);
  await p.click('.stepper .st-b[data-dir="1"]'); await sleep(100); h = await hint(p, "weight");
  ok((await val(p, "weight")) === "209.8" && h.n === 0, "a stepper tap counts as an edit: 209.8, no line (got " + (await val(p, "weight")) + ", " + h.n + ")");
  await p.goto(m.BASE + "/protein-calculator-1/"); await sleep(1600);
  ok((await hint(p, "weight")).n === 1, "protein: the line is there before signing out");
  await p.evaluate(() => window.BMAuth.signOut()); await sleep(800); h = await hint(p, "weight");
  ok((await val(p, "weight")) === "" && h.n === 0 && h.dangling === 0, "signing out clears the weigh-in and its line");
  ok(writes(m).length === 0, "nothing was written to the weight log");
  ok(!m.errors.length, "no page errors " + m.errors.join("; ")); await m.ctx.close();
  m = await member(b, { seed: seedWith([wl(30, 207.0)]) }); p = m.page;
  await p.goto(m.BASE + "/how-long-should-i-diet-calculator/"); await sleep(1600);
  ok((await val(p, "weight")) === "207" && (await hint(p, "weight")).text === "From your " + label(30) + " weigh-in", "exactly 30 days old still fills, with its line");
  await m.ctx.close();

  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; await b.close();
})();
