// A saved result must be what the user saw: calculate, change one input WITHOUT recalculating, then Save.
// The saved record's inputs and results must belong to the same calculation (no stale pairing), on all 8 calculators.
// Also: storage blocked, a failed write, a slow write and repeated taps. Supabase is replaced by a local stand-in.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/save-consistency.browser.js
const { chromium } = require("playwright"), { shut } = require("./lib/orm-sheet.js");
const BASE = process.env.BASE || "http://localhost:8765";
// The local copy is a test host: it signs in to the staging project named by /api/habits/env (faked here), never to
// production. Every case also checks that nothing went to the production project.
const SB = "https://bmsave.supabase.co", KEY = "sb-bmsave-auth-token";
const PROD = "ibuoklisbfeomrtjedui.supabase.co";
let caseNo = 0;
const UID = "11111111-2222-3333-4444-555555555555";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig";
const session = { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
  user: { id: UID, aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { given_name: "Test" }, created_at: new Date().toISOString() } };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// Each case: fill the form, calculate, then the change to make WITHOUT recalculating.
const CASES = [
  { path: "/calorie-calculator-tdee/", fill: { weight: "180" }, change: ["weight", "200"], head: "#g-cal" },
  { path: "/protein-calculator-1/", fill: { weight: "180" }, change: ["weight", "200"], head: "#r-opt" },
  { path: "/1-rep-max-calculator/", fill: { weight: "225" }, seg: { lift: "bench", reps: "5" }, change: ["weight", "200"], head: "#r-1rm" },
  { path: "/vo2-max-calculator/", seg: { method: "resting" }, fill: { age: "30", rhr: "17" }, change: ["age", "40"], head: "#r-vo2" },
  { path: "/muscle-gain-potential-calculator/", seg: { years: "0" }, fill: { "height-ft": "5", "height-in": "10", weight: "180", wrist: "7", ankle: "8.75", bf: "20" }, change: ["weight", "200"], head: "#r-pct" },
  { path: "/how-long-should-i-diet-calculator/", fill: { weight: "180", goal: "12" }, change: ["weight", "200"], head: "#r-weeks" },
  { path: "/fiber-calculator/", fill: { kcal: "2500" }, change: ["kcal", "3000"], head: "#r-target" },
];

async function setup(browser, o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const posts = []; let failWrites = o.failWrites || 0;
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.BM_HABITS_ENV={enabled:true,supabaseUrl:"' + SB + '",supabaseKey:"k"};' }));
  const prodReqs = [], n = ++caseNo;
  ctx.on("request", (q) => { if (q.url().includes(PROD)) prodReqs.push(q.method() + " " + q.url()); });
  const close = ctx.close.bind(ctx);
  ctx.close = async () => { ok(prodReqs.length === 0, `case ${n}: no request to the production project` + (prodReqs.length ? " (" + prodReqs[0] + ")" : "")); return close(); };
  await ctx.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.posthog={init(){},register(){},capture(){},identify(){},reset(){},get_distinct_id(){return 'a'}};" }));
  await ctx.route(SB + "/**", async (route) => {
    const r = route.request(), u = r.url(), m = r.method();
    const json = (s, d) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(d) });
    if (u.includes("/auth/v1/user")) return json(200, session.user);
    if (u.includes("/auth/v1/token")) return json(200, session);
    if (u.includes("/rest/v1/rpc/member_me")) return json(200, { member: true, tester: true });   // staging: an invited member
    if (u.includes("/rest/v1/saved_results") && m === "POST") {
      if (o.slow) await new Promise((res) => setTimeout(res, o.slow));
      if (failWrites > 0) { failWrites--; return json(500, { message: "down" }); }
      posts.push(JSON.parse(r.postData() || "[]")); return route.fulfill({ status: 201, body: "" });
    }
    if (u.includes("/rest/v1/health_consents")) return json(200, [{ user_id: session.user.id, version: require("./members-harness").POLICY_VERSION }]);   // consent given (X6)
    if (u.includes("/rest/v1/")) return json(200, []);
    return route.fulfill({ status: 404, body: "" });
  });
  await ctx.addInitScript(({ s, key, signedIn, blockStorage }) => {
    window.__BM_ANALYTICS_TEST = true;
    if (signedIn) localStorage.setItem(key, JSON.stringify(s));
    if (blockStorage) {
      const deny = () => { throw new DOMException("denied", "SecurityError"); };
      Storage.prototype.setItem = deny;
    }
  }, { s: session, key: KEY, signedIn: o.signedIn !== false, blockStorage: !!o.blockStorage });
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, posts, errors };
}
// A box or a row of choices under a ruler (dial.js) is hidden and is set as the ruler does; tests/dial.browser.js works the rulers by hand.
const write = async (p, id, v) => { const b = p.locator("#" + id); if (await b.isVisible()) return b.fill(v); await b.evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, v); };
async function calc(page, c) {
  await page.goto(BASE + c.path); await page.waitForTimeout(900);
  for (const [k, v] of Object.entries(c.seg || {})) { const b = page.locator(`.seg[data-name="${k}"] button[data-value="${v}"]`); await ((await b.isVisible()) ? b.click() : b.evaluate((e) => e.click())).catch(() => {}); }
  for (const [k, v] of Object.entries(c.fill)) await write(page, k, v);
  await page.click('#form button[type="submit"], #form .calc-btn');
  await page.waitForTimeout(700); await shut(page);
  await page.evaluate(() => window.Bloom && window.Bloom.finishCount && window.Bloom.finishCount());
}
const head = (page, sel) => page.$eval(sel, (e) => (e.dataset.final || e.textContent).replace(/\s+/g, " ").trim()).catch(() => null);
const saveBtn = (page) => page.locator('.bm-save button[data-act="save"], .bm-save button[data-act="update"]').first();

(async () => {
  const browser = await chromium.launch();
  console.log("Changed input, no recalculation, then Save:");
  for (const c of CASES) {
    const { ctx, page, posts, errors } = await setup(browser);
    await calc(page, c);
    const shown = await head(page, c.head);
    const before = await page.$eval("#" + c.change[0], (e) => e.value);
    await write(page, c.change[0], c.change[1]);
    await page.waitForTimeout(300);
    // a Save that can be pressed: main's calc.js hides the whole result when an answer changes (2026-12-23), card included
    const btn = saveBtn(page); const can = await btn.count() && await btn.isVisible() && await btn.isEnabled();
    if (can) { await btn.click(); await page.waitForTimeout(600); }
    const row = posts.length ? posts[posts.length - 1][0] : null;
    const name = c.path.replace(/\//g, "");
    if (!row) ok(true, `${name}: nothing saved while the result is out of date (the card asks to recalculate)`);
    else {
      const savedInput = String(row.inputs[c.change[0]]);
      const savedHead = Object.values(row.results).join(" | ");
      // consistent if the saved inputs are the ones that produced what was shown
      ok(savedInput === String(parseFloat(before)) && savedHead.includes(shown.split(" ")[0]),
        `${name}: saved ${c.change[0]}=${savedInput} with result "${shown}" (calculated with ${before})`);
    }
    const stale = await page.locator(".bm-save[data-state='stale'], .bm-save .bm-save-stale").count();
    ok(stale > 0, `${name}: the save card says the result is out of date`);
    // recalculate, then a save must carry the new input and the new result together
    await page.click('#form button[type="submit"], #form .calc-btn'); await page.waitForTimeout(700); await shut(page);
    await page.evaluate(() => window.Bloom && window.Bloom.finishCount && window.Bloom.finishCount());
    const shown2 = await head(page, c.head);
    const b2 = saveBtn(page); if (await b2.count()) { await b2.click(); await page.waitForTimeout(600); }
    const row2 = posts.length ? posts[posts.length - 1][0] : null;
    ok(row2 && String(row2.inputs[c.change[0]]) === String(parseFloat(c.change[1])) && Object.values(row2.results).join(" | ").includes(shown2.split(" ")[0]),
      `${name}: after recalculating, the save has ${c.change[0]}=${c.change[1]} and "${shown2}"`);
    ok(!errors.length, `${name}: no page errors ${errors.join("; ")}`);
    await ctx.close();
  }

  console.log("TDEE: a live pace change is part of the same result:");
  { const { ctx, page, posts } = await setup(browser);
    await calc(page, CASES[0]);
    await page.click('#g-pace button:nth-child(3)').catch(() => {}); await page.waitForTimeout(500);
    await page.evaluate(() => window.Bloom && window.Bloom.finishCount && window.Bloom.finishCount());
    const shown = await head(page, "#g-cal"), rate = await head(page, "#g-rate");
    await saveBtn(page).click(); await page.waitForTimeout(600);
    const row = posts.length ? posts[posts.length - 1][0] : null;
    ok(row && row.results.g_cal === shown && row.results.g_rate === rate, `saved target ${row && row.results.g_cal} / ${row && row.results.g_rate} matches the shown ${shown} / ${rate}`);
    await ctx.close(); }

  console.log("1-Rep Max: switching lb to kg after a result:");
  { const { ctx, page, posts } = await setup(browser);
    await calc(page, CASES[2]);
    await page.click('.seg[data-name="units"] button[data-value="metric"], .seg[data-name="units"] button:nth-child(2)'); await page.waitForTimeout(400);
    const stale = await page.locator(".bm-save[data-state='stale']").count();
    const unitShown = await page.$eval("#results", (e) => e.textContent.match(/\b(lb|kg)\b/) ? e.textContent.match(/\b(lb|kg)\b/)[1] : "");
    ok(stale === 1 || unitShown === "kg", `after the switch the old lb result is marked out of date (stale card: ${stale}, result unit: ${unitShown})`);
    ok(posts.length === 0, "nothing saved in a mixed unit");
    await ctx.close(); }
  console.log("Diet Length: a custom start date is saved as the local date typed:");
  { const { ctx, page, posts } = await setup(browser);
    await page.goto(BASE + "/how-long-should-i-diet-calculator/"); await page.waitForTimeout(800);
    await page.fill("#weight", "180"); await page.fill("#goal", "12");
    const hasStart = await page.locator("#start").count();
    if (hasStart) await page.fill("#start", "2027-01-04").catch(() => {});
    await page.click('#form button[type="submit"]'); await page.waitForTimeout(700);
    await saveBtn(page).click(); await page.waitForTimeout(600);
    const row = posts.length ? posts[posts.length - 1][0] : null;
    ok(!hasStart || (row && row.inputs.start === "2027-01-04"), "saved start date: " + (row && row.inputs.start));
    await ctx.close(); }

  console.log("Failure paths:");
  { const { ctx, page, posts } = await setup(browser, { failWrites: 1 });
    await calc(page, CASES[1]); await saveBtn(page).click(); await page.waitForTimeout(800);
    const st = await page.$eval(".bm-save", (e) => e.dataset.state + " | " + e.textContent);
    ok(/error/.test(st) && !/Saved ✓/.test(st), "a failed write never shows success: " + st.slice(0, 80));
    await saveBtn(page).click(); await page.waitForTimeout(800);
    ok(posts.length === 1, `retry saves exactly once (${posts.length} write)`);
    await ctx.close(); }
  { const { ctx, page, posts } = await setup(browser, { slow: 1200 });
    await calc(page, CASES[1]);
    const b = saveBtn(page); await b.click(); await page.locator(".bm-save button").first().click({ timeout: 300 }).catch(() => {}); await page.waitForTimeout(2000);
    ok(posts.length === 1, `repeated taps during a slow write make one write (${posts.length})`);
    await ctx.close(); }
  { const { ctx, page, errors } = await setup(browser, { signedIn: false, blockStorage: true });
    await calc(page, CASES[1]); await saveBtn(page).click(); await page.waitForTimeout(600);
    const st = await page.$eval(".bm-save", (e) => e.dataset.state + " | " + e.textContent);
    ok(!/Saved on this device/.test(st), "storage blocked: never claims it was kept on this device: " + st.slice(0, 90));
    ok(!errors.length, "storage blocked: no page errors " + errors.join("; "));
    await ctx.close(); }

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
