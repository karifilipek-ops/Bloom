// The "sign in" button, top right on the live site: there from the first frame (layout.js), the same before and after
// auth.js takes it over, there all the way through a page change, and a tap that comes before auth.js still opens it.
// The local copy is served under the live address; nothing real is contacted. Run: node tests/account-button.browser.js
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765", LIVE = "https://www.bodymath.io", KEY = "sb-ibuoklisbfeomrtjedui-auth-token";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const BTN = ".bm-acct-btn";
const look = (p) => p.evaluate((s) => { const b = document.querySelector(s); if (!b) return null; const r = b.getBoundingClientRect(), c = getComputedStyle(b);
  return JSON.stringify([r.x, r.y, r.width, r.height, c.fontFamily, c.fontSize, c.letterSpacing, c.color, c.backgroundColor, c.borderColor, c.borderRadius, c.boxShadow]); }, BTN);
async function open(b, width, o = {}) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: width < 500, hasTouch: width < 500 });
  const gate = {}; gate.wait = new Promise((r) => { gate.go = r; }); if (!o.hold) gate.go();
  await ctx.route("**/*", (r) => r.abort());
  await ctx.route(LIVE + "/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/ingest/")) return r.fulfill({ status: 204, body: "" });
    if (u.pathname === "/assets/js/auth.js") { if (o.lost) return r.abort(); await gate.wait; }
    await r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }).catch(() => {});
  });
  await ctx.addInitScript(([k, held]) => { if (held) localStorage.setItem(k, "{}");
    const t = []; window.__seen = t; const f = () => { if (document.body && document.querySelector("main")) t.push(!!document.querySelector(".bm-acct-btn")); if (t.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); }, [KEY, !!o.signedIn]);
  const p = await ctx.newPage(); return { ctx, p, gate };
}
(async () => {
  const b = await chromium.launch();
  await Promise.all([[390, "/"], [390, "/protein-calculator-1/"], [390, "/trending-weight-tracker/"], [1280, "/"], [1280, "/fiber-calculator/"]].map(async ([w, path]) => {
    const { ctx, p, gate } = await open(b, w, { hold: true }), n = w + " " + path;
    await p.goto(LIVE + path, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1500);
    const before = await look(p); ok(!!before && (await p.locator(".bm-acct[data-early]").count()) === 1, n + ": there before auth.js");
    ok(await p.evaluate(() => window.__seen.length > 0 && window.__seen.every(Boolean)), n + ": from the first frame on");
    await p.click(BTN); gate.go();
    await p.waitForSelector(".bm-acct-menu:not([hidden]) .bm-signin", { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(500);
    ok((await p.locator(".bm-acct-menu:not([hidden]) .bm-signin").count()) === 1, n + ": a tap before auth.js opens the menu once it's here");
    await p.keyboard.press("Escape"); await p.mouse.move(1, 700); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.waitForTimeout(300);
    const after = await look(p); ok(after === before, n + ": looks the same before and after" + (after === before ? "" : "\n     " + before + "\n     " + after));
    ok((await p.locator(".bm-acct").count()) === 1 && (await p.locator("[data-early]").count()) === 0, n + ": one button, taken over");
    await ctx.close();
  }));
  await Promise.all([
    (async () => { const { ctx, p } = await open(b, 390); await p.goto(LIVE + "/", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(2000);
      for (const [step, act] of [["home to a tool", () => p.click('main a[href="/fiber-calculator/"]')], ["and back", () => p.click(".alltools")]]) {
        await act(); await p.waitForTimeout(2600);
        ok(await p.evaluate(() => window.__seen.length > 5 && window.__seen.every(Boolean)), step + ": the new page has it in every frame"); }
      await ctx.close(); })(),
    (async () => { const { ctx, p } = await open(b, 390, { hold: true, signedIn: true }); await p.goto(LIVE + "/", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1200);
      ok((await p.locator(".bm-acct").count()) === 0, "a browser holding a sign-in never sees \"sign in\" first"); await ctx.close(); })(),
    (async () => { const { ctx, p } = await open(b, 390, { lost: true }); await p.goto(LIVE + "/", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1200);
      ok((await p.locator(".bm-acct").count()) === 0, "auth.js can't load: no button that does nothing"); await ctx.close(); })()
  ]);
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
