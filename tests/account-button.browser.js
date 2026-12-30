// The "sign in" button on the live site, centred in the footer under Tiny and above the legal links: there from the first
// frame (layout.js), the same before and after auth.js takes it over, there all the way through a page change, and a tap
// that comes before auth.js still opens it. It opens a sheet that rises from the bottom of the screen (the middle on a
// wide one), closes four ways and hands focus back.
// The local copy is served under the live address; nothing real is contacted. Run: node tests/account-button.browser.js
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765", LIVE = "https://www.bodymath.io", KEY = "sb-ibuoklisbfeomrtjedui-auth-token";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const BTN = ".bm-acct-btn";
const look = (p) => p.evaluate((s) => { const b = document.querySelector(s); if (!b) return null; const r = b.getBoundingClientRect(), c = getComputedStyle(b);
  return JSON.stringify([r.x, Math.round(r.y + scrollY), r.width, r.height, c.fontFamily, c.fontSize, c.letterSpacing, c.color, c.backgroundColor, c.borderColor, c.borderRadius, c.boxShadow]); }, BTN);
// where it stands: centred on the page, below the lockup (Tiny stands on its bottom edge), above the links, inside the footer, not the corner
const place = (p) => p.evaluate(() => { const q = (s) => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
  const k = q(".bm-acct-foot .bm-acct-btn"), wrap = q(".site-footer .by-wrap"), legal = q(".bm-legal"); if (!k || !legal) return { ok: false };
  const above = Math.round(k.top - (wrap ? wrap.bottom : 0)), below = Math.round(legal.top + 12 - k.bottom), off = Math.round(Math.abs(k.left + k.width / 2 - document.documentElement.clientWidth / 2));
  return { ok: above >= 12 && below >= 12 && off <= 1 && !!document.querySelector(".site-footer .bm-acct-btn"), above, below, off }; });
async function open(b, width, o = {}) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: width < 500, hasTouch: width < 500 });
  const gate = {}; gate.wait = new Promise((r) => { gate.go = r; }); if (!o.hold) gate.go();
  await ctx.route("**/*", (r) => r.abort());
  await ctx.route(LIVE + "/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/ingest/")) return r.fulfill({ status: 204, body: "" });
    if (u.pathname === "/assets/js/auth.js") { if (o.lost) return r.abort(); await gate.wait; }
    try { await r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); } catch (e) {}   // a picture still loading when its page closes
  });
  await ctx.addInitScript(([k, held]) => { if (held) localStorage.setItem(k, "{}");
    const t = []; window.__seen = t; const f = () => { if (document.body && document.querySelector("footer.site-footer")) t.push(!!document.querySelector(".bm-acct-btn")); if (t.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); }, [KEY, !!o.signedIn]);
  const p = await ctx.newPage(); return { ctx, p, gate };
}
(async () => {
  const b = await chromium.launch();
  await Promise.all([[390, "/"], [390, "/protein-calculator-1/"], [390, "/trending-weight-tracker/"], [390, "/1-rep-max-calculator/"], [390, "/privacy/"], [1280, "/"], [1280, "/fiber-calculator/"]].map(async ([w, path]) => {
    const { ctx, p, gate } = await open(b, w, { hold: true }), n = w + " " + path;
    await p.goto(LIVE + path, { waitUntil: "domcontentloaded" }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
    const before = await look(p); ok(!!before && (await p.locator(".bm-acct[data-early]").count()) === 1, n + ": there before auth.js");
    const at = await place(p); ok(at.ok, n + ": centred under Tiny's lockup, above the legal links, touching neither " + JSON.stringify(at));
    ok(await p.evaluate(() => window.__seen.length > 0 && window.__seen.every(Boolean)), n + ": from the first frame on");
    await p.click(BTN); gate.go();
    await p.waitForSelector("dialog.bm-signsheet[open] .bm-signin", { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(900);
    ok((await p.locator("dialog.bm-signsheet[open] .bm-signin").count()) === 1, n + ": a tap before auth.js opens the sheet once it's here");
    await p.keyboard.press("Escape"); await p.mouse.move(1, 700); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.waitForTimeout(900);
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
  // the sheet: rises from the bottom edge, the page dimmed behind; X, Escape and a tap outside close it; focus comes back
  for (const [w, calm] of [[390, false], [360, true], [1280, false]]) {
    const { ctx, p } = await open(b, w); if (calm) await p.emulateMedia({ reducedMotion: "reduce" });
    const n = w + (calm ? " reduced motion" : ""), D = "dialog.bm-signsheet";
    await p.goto(LIVE + "/fiber-calculator/", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(2500);
    ok((await p.locator(".bm-acct-menu .bm-signin").count()) === 0, n + ": nothing hangs from the button");
    const rise = await p.evaluate(async (D) => { document.querySelector(".bm-acct-btn").scrollIntoView({ block: "center" }); document.querySelector(".bm-acct-btn").click(); const t = [];
      for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); const d = document.querySelector(D + "[open]"); if (d) t.push(Math.round(d.getBoundingClientRect().top)); } return { t, vh: innerHeight }; }, D);
    const end = await p.evaluate((D) => { const d = document.querySelector(D), r = d.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), mid: Math.round(r.top + r.height / 2), vh: innerHeight, modal: d.matches(":modal"), back: getComputedStyle(d, "::backdrop").backgroundColor }; }, D);
    if (calm) ok(rise.t.filter((x) => Math.abs(x - end.top) > 2).length <= 2, n + ": simply there"); else {
      ok(rise.t[0] > rise.vh * 0.7 && rise.t.every((x, i) => !i || x <= rise.t[i - 1] + 1) && new Set(rise.t).size > 6, n + ": it rises all the way from the bottom edge, never back down (" + rise.t.slice(0, 5) + " ... " + rise.t.at(-1) + ")"); }
    ok(end.modal && end.back !== "rgba(0, 0, 0, 0)" && (w < 700 ? end.bottom === end.vh : Math.abs(end.mid - end.vh / 2) <= 2), n + ": it stands " + (w < 700 ? "on the bottom edge" : "in the middle") + ", the page dimmed " + JSON.stringify(end));
    for (const [how, shut] of [["X", () => p.click(D + ' [data-mb="close"]')], ["Escape", () => p.keyboard.press("Escape")], ["a tap outside", () => p.mouse.click(w / 2, 20)]]) {
      if (!(await p.locator(D + "[open]").count())) { await p.click(".bm-acct-btn"); await p.waitForSelector(D + "[open] .bm-signin"); await p.waitForTimeout(800); }
      await shut(); await p.waitForTimeout(900);
      ok((await p.locator(D).count()) === 0 && await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("bm-acct-btn")), n + ": " + how + " closes it and focus is back on the button"); }
    await ctx.close();
  }
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
