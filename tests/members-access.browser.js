// Members beta access (invite-only): signed out, uninvited or revoked, invited, existing Habits tester; two members on one
// device; held screens and late answers across a switch. In-browser, against the stand-in database in
// tests/members-harness.js, which applies the same rules as supabase/staging/overlay/010_staging_gate.sql (own rows
// only, members only). The real rule itself is tested in tests/members/db.test.js. Run: node tests/members-access.browser.js
const { chromium } = require("playwright"); const { member, SEEDS, R, day } = require("./members-harness");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
// A box under a ruler (dial.js) is hidden and is set as the ruler does.
const write = async (p, id, v) => { const b = p.locator("#" + id); if (await b.isVisible()) return b.fill(v); await b.evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, v); };
const CALCS = [["/calorie-calculator-tdee/", { weight: "180" }], ["/protein-calculator-1/", { weight: "180" }], ["/1-rep-max-calculator/", { weight: "225" }, { lift: "bench", reps: "1" }],
  ["/vo2-max-calculator/", { age: "30", rhr: "17" }, { method: "resting" }],
  ["/muscle-gain-potential-calculator/", { "height-ft": "5", "height-in": "10", weight: "180", wrist: "7", ankle: "8.75", bf: "20" }, { years: "0" }]   /* body fat and years have no default */, ["/how-long-should-i-diet-calculator/", { weight: "180", goal: "12" }]];
(async () => {
  const b = await chromium.launch();
  console.log("1. Signed out: calculators free, the Weight example only");
  { const m = await member(b, { signedIn: false }); const p = m.page;
    let n = 0;
    for (const [u, fill, seg] of CALCS) {
      await p.goto(m.BASE + u); await sleep(900);
      for (const [k, v] of Object.entries(seg || {})) await p.evaluate(([k, v]) => { const b = document.querySelector(`.seg[data-name="${k}"] button[data-value="${v}"]`); if (b) b.click(); }, [k, v]);
      for (const [k, v] of Object.entries(fill)) await write(p, k, v);
      await p.click("#form button[type=submit]"); await sleep(900); await require("./lib/orm-sheet.js").shut(p);
      if (await p.evaluate(() => { const e = document.querySelector("#results"); return !!e && !e.hidden && e.getBoundingClientRect().height > 50; })) n++;
    }
    ok(n === CALCS.length, "all " + CALCS.length + " calculators give a result signed out (" + n + "/" + CALCS.length + ")");   // six since Strength Standards joined 1-Rep Max (main, 2026-12-23)
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(1800);
    ok(/Example/i.test(await p.textContent("#tracker")) && !m.log.some((x) => /weight_log/.test(x.path)), "Weight: the example only, nothing read from any account");
    await p.goto(m.BASE + "/profile/"); await sleep(1500);
    ok(!(await p.locator(".mb-tabs").count()), "signed out: no member tabs");
    await m.ctx.close(); }

  console.log("2. Signed in, not invited (or revoked)");
  { const m = await member(b, { signedIn: false, member: false, seed: "empty" }); const p = m.page;
    await m.ctx.route("**/auth/v1/authorize**", (r) => { const u = new URL(r.request().url()); r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?code=simulated" } }); });
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1200); await p.fill("#weight", "190"); await p.click("#form button[type=submit]"); await sleep(1200);
    await p.click(".bm-save [data-act=save]"); await sleep(900); await p.click("dialog.mb-sheet[open] .bm-google"); await sleep(3500);
    ok(/open to this account/i.test(await p.textContent(".bm-save")) && !(await p.locator(".bm-save button").count()), "a save started signed out, then signed in uninvited: the card says it isn't open to this account, no button");
    ok(!m.db.saved_results.length && !m.log.some((x) => x.m === "POST" && /saved_results/.test(x.path)), "nothing was sent to the account");
    ok(/[\d,]+/.test(await p.textContent("#g-cal")), "the calculator itself still works");
    for (const u of ["/profile/", "/trending-weight-tracker/", "/profile/?view=results"]) {
      await p.goto(m.BASE + u); await sleep(1800);
      const tx = await p.textContent("main"); ok(/open to this account/i.test(tx) && !(await p.locator(".mb-tabs").count()), u + ": not-open screen, no member tabs" + (/open to this account/i.test(tx) ? "" : " [" + tx.replace(/\s+/g, " ").slice(0, 120) + "]"));
    }
    { const foot = () => p.evaluate(() => { const f = document.querySelector(".site-footer"), v = (s) => { const e = f && f.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden"; }; return { name: v(".by-name"), handle: v(".by-ig") }; });
      const onInvite = await foot();
      await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1500);
      const onCalc = await foot();
      ok(onInvite.name && !onInvite.handle && onCalc.handle, "A6: the uninvited screen's footer keeps 'Built by Tony' without the handle; a calculator's footer still has it " + JSON.stringify({ onInvite, onCalc })); }
    await p.goto(m.BASE + "/profile/"); await sleep(1800);
    ok((await p.textContent(".mb-invite .mb-note")).replace(/\s+/g, " ").trim() === "The profile, weight tracker, measurements and progress photos aren\u2019t open to this account yet.",
      "/profile/: the invite copy names the profile, weight tracker, measurements and progress photos");
    await p.goto(m.BASE + "/"); await sleep(1800);
    ok(!(await p.locator(".mb-mytools, .mb-tabs").count()), "home: no My tools, no tabs");
    // later invited: the save kept on this device belongs to this account only
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close(); }

  console.log("3. Invited member (no Habits), and an existing Habits tester");
  { const m = await member(b, { seed: "established", noHabits: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok((await p.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent).join(","))) === "Profile,Weight,Calculators", "invited member: Profile, Weight, Calculators");
    await p.click(".mb-tab[href='/trending-weight-tracker/']"); await sleep(2000);
    ok(await p.locator("#mb-wchart").count() === 1, "Weight works with Habits and XP unavailable");
    await p.goto(m.BASE + "/habits/"); await sleep(2200);
    ok(!/Up next|Your habits/.test(await p.textContent("#habits")), "an invitation never unlocks Habits");
    await m.ctx.close(); }
  { const m = await member(b, { seed: "established", tester: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok((await p.$$eval(".mb-tab span", (e) => e.map((x) => x.textContent).join(","))) === "Profile,Weight,Habits,Calculators", "existing Habits tester: four tabs");
    await m.ctx.close(); }

  console.log("4. Two members on one device: own records only; switching with slow answers, Back and reload");
  { const A = "aaaaaaaa-0000-0000-0000-000000000001", B = "bbbbbbbb-0000-0000-0000-000000000002";
    const seedA = () => { const s = SEEDS.established(); s.profiles[0].display_name = "Avery"; s.weight_log.forEach((w) => { w.weight = +(w.weight + 30).toFixed(1); w.note = w.note ? "A-only note" : null; }); return s; };
    const m = await member(b, { uid: A, email: "a@example.test", seed: seedA }); const p = m.page;
    m.invite(B);
    await m.ctx.addInitScript(() => {
      const seen = []; let n = 0;
      const st = () => { const t = document.body ? document.body.innerText : ""; if (/Avery|A-only note|23\d\.\d lb/.test(t)) seen.push(location.pathname + ":" + (t.match(/Avery|A-only note|23\d\.\d lb/) || [""])[0]); if (++n < 120) requestAnimationFrame(st); else sessionStorage.setItem("__aseen", JSON.stringify(seen)); };
      if (sessionStorage.getItem("__watchA")) requestAnimationFrame(st);
      addEventListener("pagehide", () => { const all = JSON.parse(sessionStorage.getItem("__aseenAll") || "[]"); sessionStorage.setItem("__aseenAll", JSON.stringify(all.concat(seen))); });
    });
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok(/Avery/.test(await p.textContent("#profile")), "A sees A's profile");
    await p.click(".mb-tab[href='/trending-weight-tracker/']"); await sleep(2000);
    ok(/23\d\.\d/.test(await p.textContent("#tracker")), "A sees A's weigh-ins");
    // A signs out in another tab and B signs in on this device; B's answers are slow
    m.setSlow(700);
    await m.signInAs(B, "b@example.test", () => { const s = SEEDS.established(); s.profiles[0].display_name = "Blake"; return s; });
    await p.evaluate(() => sessionStorage.setItem("__watchA", "1"));
    await p.click(".mb-tab[href='/profile/']"); await sleep(3500);
    ok(/Blake/.test(await p.textContent("#profile")) && !/Avery/.test(await p.textContent("#profile")), "after the switch: B's profile");
    await p.goBack(); await sleep(3000);
    await p.reload(); await sleep(3000);
    await p.goto(m.BASE + "/profile/?x=1"); await sleep(2500);
    const seenA = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__aseenAll") || "[]").concat(JSON.parse(sessionStorage.getItem("__aseen") || "[]")));
    ok(seenA.length === 0, "no frame after the switch showed A's name, note or weights (" + seenA.slice(0, 3).join(", ") + ")");
    m.setSlow(0);
    // B's export and logbook hold only B's rows
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2200);
    ok(!/23\d\.\d|A-only/.test(await p.textContent("#tracker")), "B's logbook: only B's weigh-ins");
    ok(m.db.weight_log.some((w) => w.user_id === A) && m.db.weight_log.some((w) => w.user_id === B), "both accounts' data is intact");
    ok(!m.errors.length, "no page errors " + m.errors.join("; "));
    await m.ctx.close(); }

  console.log("5. Revoked during an open session; a sheet opened by the previous account");
  { const m = await member(b, { seed: "notToday" }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    await p.click("#mb-wcard [data-act=log]"); await sleep(900); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.0");
    m.setMember("11111111-2222-3333-4444-555555555555", false);
    const before = m.db.weight_log.length;
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1500);
    ok(m.db.weight_log.length === before && /hasn.t been saved|wasn.t|Try again/i.test(await p.textContent("dialog.mb-sheet[open]")), "revoked mid-session: the weigh-in isn't saved and never looks saved");
    await p.reload(); await sleep(2200);
    ok(/open to this account/i.test(await p.textContent("main")) && !(await p.locator(".mb-tabs").count()), "after reload: not open, no tabs, nothing of theirs shown");
    m.setMember("11111111-2222-3333-4444-555555555555", true);
    await p.reload(); await sleep(2200);
    await p.click("#mb-wcard [data-act=log]"); await sleep(900); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.2");
    await m.signInAs("cccccccc-0000-0000-0000-000000000003", "c@example.test"); m.invite("cccccccc-0000-0000-0000-000000000003");
    await p.evaluate(() => document.dispatchEvent(new Event("bm:auth-recheck")));
    await p.evaluate(async () => { const c = await window.BMAuth.client(); await c.auth.getSession(); });
    await sleep(600);
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1200);
    ok(!m.db.weight_log.some((w) => w.user_id === "cccccccc-0000-0000-0000-000000000003"), "a sheet opened by one account never saves into another");
    await m.ctx.close(); }

  console.log("6. Before the test database has the invite rule: the preview works as before");
  { const m = await member(b, { seed: "established", noMemberRule: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok(await p.locator("#mb-wcard").count() === 1 && await p.locator(".mb-tabs").count() === 1, "member_me missing: Profile works (the database rule isn't there to enforce yet)");
    await m.ctx.close(); }
  console.log("7. The membership check fails or is unavailable: nothing private shows, nothing is saved");
  { const m = await member(b, { seed: "established", memberDown: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    const t = await p.textContent("main");
    ok(/couldn.t check your account/i.test(t) && !/205\.\d|Alex/.test(t) && !(await p.locator(".mb-tabs").count()) && !m.log.some((x) => x.m === "GET" && /weight_log|saved_results/.test(x.path)), "check down: Profile says it couldn't check, shows no data, no tabs, reads nothing");
    const retry = await p.$eval(".mb-invite button.mb-btn", (x) => ({ act: x.getAttribute("data-act"), onclick: x.hasAttribute("onclick"), text: x.textContent.trim() })).catch(() => null);
    ok(!!retry && retry.act === "mb-reload" && !retry.onclick && retry.text === "Try again", "check down: 'Try again' has data-act=mb-reload and no onclick attribute [" + JSON.stringify(retry) + "]");
    const reloaded = p.waitForNavigation({ timeout: 5000 }).then(() => true, () => false);
    await p.click('.mb-invite [data-act="mb-reload"]');
    ok(await reloaded, "check down: 'Try again' reloads the page"); await sleep(2000);
    ok(/couldn.t check your account/i.test(await p.textContent("main")), "check down: after the reload the page still says it couldn't check (no inline handler needed)");
    await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(1200); await p.fill("#weight", "190"); await p.click("#form button[type=submit]"); await sleep(1500);
    ok(/couldn.t check your account/i.test(await p.textContent(".bm-save")) && !m.log.some((x) => x.m === "POST" && /saved_results/.test(x.path)), "check down: the calculator works, its save card says it couldn't check, nothing sent");
    m.setMemberDown(false);
    await p.click(".bm-save [data-act=recheck]"); await sleep(1500);
    ok(/Save my calorie goal/i.test(await p.textContent(".bm-save")), "check back up: Try again brings back Save");
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok(await p.locator("#mb-wcard").count() === 1, "check back up: Profile loads again");
    await m.ctx.close(); }
  { const m = await member(b, { seed: "established", noMemberRule: true, membersRule: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(2200);
    ok(/couldn.t check your account/i.test(await p.textContent("main")) && !(await p.locator("#mb-wcard").count()), "with the staging gate (HABITS_MEMBERS_RULE=required): a missing check fails closed");
    await m.ctx.close(); }
  console.log("8. Weigh-ins saved on this device: the count only includes rows an account would take, on every page");
  { // impossible dates, out-of-range weights, a duplicate date, a pre-2000 and a future date: one usable weigh-in
    const local = [{ date: "2026-13-01", weight: 180, unit: "lb" }, { date: "2026-02-30", weight: 180, unit: "lb" }, { date: "2026-12-32", weight: 180, unit: "lb" },
      { date: day(2), weight: 43.9, unit: "lb" }, { date: day(3), weight: 700.1, unit: "kg" }, { date: day(1), weight: 181, unit: "lb" },
      { date: "1999-12-31", weight: 180, unit: "lb" }, { date: day(-2), weight: 180, unit: "lb" }, { date: day(4), weight: 180, unit: "st" }, { date: day(1), weight: 180, unit: "lb" }];
    const m = await member(b, { signedIn: false, seed: "empty", local }); const p = m.page;
    await p.goto(m.BASE + "/privacy/"); await sleep(1500);
    const pr = await p.evaluate(() => ({ trend: typeof BMTrend, wv: typeof BMWeightValidate, n: BMAuth.localWeighins() }));
    ok(pr.trend === "undefined" && pr.wv === "undefined" && pr.n === 1 && !m.errors.length, `/privacy/ (no trend.js, no weight-validate.js): localWeighins() = ${pr.n} (BMTrend ${pr.trend}, BMWeightValidate ${pr.wv}) ` + m.errors.join("; "));
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2200);
    const tr = await p.evaluate(() => ({ trend: typeof BMTrend, wv: typeof BMWeightValidate, n: BMAuth.localWeighins() }));
    ok(tr.trend === "object" && tr.wv === "object" && tr.n === 1 && !m.errors.length, `the tracker (both loaded) agrees: localWeighins() = ${tr.n} ` + m.errors.join("; "));
    await m.ctx.close(); }
  console.log("9. Signing in on a page without the Weight tab never uploads this device's weigh-ins (W7)");
  for (const path of ["/privacy/", "/workout-tracker/"]) {
    const local = [{ date: day(3), weight: 210, unit: "lb", note: "", tags: [], edited: new Date().toISOString() }, { date: day(4), weight: 211, unit: "lb", note: "", tags: [], edited: new Date().toISOString() }];
    const m = await member(b, { seed: "empty", local }); const p = m.page;
    await p.goto(m.BASE + path); await sleep(2600);
    const st = await p.evaluate(() => ({ members: typeof window.BMMembers, auth: !!(window.BMAuth && window.BMAuth.user()), n: JSON.parse(localStorage.getItem("bm.weighins") || "[]").length }));
    ok(st.auth && st.members === "undefined", path + ": signed in, and the page has no Weight tab code (BMMembers " + st.members + ")");
    ok(!m.log.some((x) => x.m === "POST" && /weight_log/.test(x.path)) && !m.db.weight_log.length, path + ": no POST to weight_log, nothing added to the account");
    ok(st.n === 2, path + ": the weigh-ins are still on this device (" + st.n + ")");
    ok(!m.errors.length, path + ": no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
})();
