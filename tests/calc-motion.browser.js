// Browser test: the calculators' shared movements (calc.js, day.css), measured frame by frame. Each one has to pass through the
// middle, end where it used to end, turn round when tapped again, and be still with reduced motion.   node tests/calc-motion.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io", PAGE = "/calorie-calculator-tdee/";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
// what `look` says on every frame for `ms`, starting with `act`
const film = (p, act, look, ms) => p.evaluate(([act, look, ms]) => new Promise((done) => { const f = new Function("return " + look), out = [], t0 = performance.now(); new Function(act)(); (function go() { out.push({ t: performance.now() - t0, v: f() }); performance.now() - t0 < ms ? requestAnimationFrame(go) : done(out); })(); }), [act, look, ms]);

(async () => {
  const browser = await chromium.launch();
  const open = async (calm, page = PAGE) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 680 }, hasTouch: true, isMobile: true, reducedMotion: calm ? "reduce" : "no-preference" }), p = await ctx.newPage(); await ctx.addInitScript(require("./lib/choices.js").choices);
    await ctx.route("**/*", (r) => { const u = new URL(r.request().url()), f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : ""); if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort(); fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" }); });
    p.on("pageerror", (e) => ok(false, page + ": " + e.message)); await p.goto(BASE + page); await p.waitForTimeout(1600); return p;
  };
  const FOLD = "(()=>{const d=document.querySelector('main .faq details');return [d.offsetHeight,d.open]})()", TAP = "document.querySelector('main .faq summary').click()";
  const RESULT = "(()=>{const r=document.getElementById('results'),v=r.querySelector('.big.main .v');return {hidden:r.hidden,o:+getComputedStyle(r).opacity,top:v.getBoundingClientRect().top,n:+v.textContent.replace(/\\D/g,'')}})()";
  const low = (p) => p.evaluate(() => { document.activeElement.blur(); const b = document.querySelector("#form [type=submit]"); window.scrollBy({ top: b.getBoundingClientRect().top - 560, behavior: "instant" }); });

  await Promise.all([
    (async () => {      // 1. a question opens and closes with the page, and turns round
      const p = await open(), shut = (await p.evaluate(FOLD))[0];
      const o = await film(p, TAP, FOLD, 900), full = o[o.length - 1].v[0], c = await film(p, TAP, FOLD, 800);
      ok(full > shut + 100 && o.filter((f) => f.v[0] > shut + 2 && f.v[0] < full - 2).length >= 4, "a question opens through the middle");
      ok(c.filter((f) => f.v[0] > shut + 2 && f.v[0] < full - 2).length >= 4 && c[c.length - 1].v[0] === shut && !c[c.length - 1].v[1], "and closes through the middle, to where it started");
      const t = await film(p, TAP + ";setTimeout(()=>{" + TAP + "},150)", FOLD, 1100); ok(t[t.length - 1].v[0] === shut && !t[t.length - 1].v[1], "a second tap part-way turns it round");
      await p.context().close();
    })(),
    (async () => {      // 2. the count waits for the page to get there; 3. an old result fades before the page closes up
      const p = await open(); await p.fill("#weight", "180"); await low(p); await p.waitForTimeout(300);
      const f = await film(p, "document.querySelector('#form [type=submit]').click()", RESULT, 2600), end = f[f.length - 1].v;
      ok(await p.evaluate(() => { const c = document.querySelector("#results .bm-save"); return c && parseInt(c._snap.results.r_tdee.replace(/\D/g, "")); }) === end.n, "what the save card read while it counted is the finished number");
      ok(end.n > 1000 && !end.hidden && end.o === 1, "the result ends whole (" + end.n + ")");
      ok(f.filter((x) => x.v.top > 680 * 0.6 && !x.v.hidden).every((x) => x.v.n === 0), "nothing is counted before it can be seen");
      ok(f.some((x) => x.v.n > 0 && x.v.n < end.n), "then it counts");
      await p.evaluate(() => { const b = document.querySelector("#form [type=submit]"); window.scrollBy({ top: b.getBoundingClientRect().top - 350, behavior: "instant" }); }); await p.waitForTimeout(200);
      const g = await film(p, "document.querySelectorAll('[data-name=hours] button')[3].click()", RESULT, 700); ok(g.some((x) => !x.v.hidden && x.v.o < 0.9) && g[g.length - 1].v.hidden, "an old result fades, then goes");
      await p.evaluate(() => { document.querySelector("#form [type=submit]").click(); }); await p.waitForTimeout(1800);
      await film(p, "document.querySelectorAll('[data-name=hours] button')[0].click();setTimeout(()=>document.querySelector('#form [type=submit]').click(),60)", RESULT, 1800);
      const back = await p.evaluate(RESULT); ok(!back.hidden && back.o === 1 && !(await p.evaluate(() => document.getElementById("results").inert)), "calculating while it fades brings the new one, whole and usable");
      await p.context().close();
    })(),
    (async () => {      // 4. every control answers a press; 5. a choice's check opens; 6. the note is never see-through
      const p = await open(); await p.mouse.move(1, 1);
      for (const s of ["[data-name=sex] button >> nth=1", "[data-name=hours] button >> nth=2", "main .info >> nth=0", "main .faq summary >> nth=0"]) {
        const e = p.locator(s); await e.scrollIntoViewIfNeeded(); const look = () => e.evaluate((n) => { const c = getComputedStyle(n); return c.backgroundColor + c.transform; }), was = await look(); await e.hover(); await p.mouse.down(); await p.waitForTimeout(180); ok(await look() !== was, "shows it is pressed: " + s); await p.mouse.move(1, 1); await p.mouse.up();
      }
      const w = await film(p, "document.querySelectorAll('[data-name=sex] button')[1].click()", "parseFloat(getComputedStyle(document.querySelectorAll('[data-name=sex] button')[1],'::before').width)", 400);
      ok(w[0].v < 2 && w.some((x) => x.v > 2 && x.v < 12) && w[w.length - 1].v === 14, "the check opens beside the word");
      const n = await film(p, "document.querySelector('main .info').click()", "(()=>{const e=document.getElementById(document.querySelector('main .info').getAttribute('aria-controls'));return [e.hidden,getComputedStyle(e).opacity]})()", 300);
      ok(n.every((x) => !x.v[0] && x.v[1] === "1"), "the note under a ? is solid from its first frame"); await p.context().close();
    })(),
    (async () => {      // 7. reduced motion: all of it at once
      const p = await open(true), o = await film(p, TAP, FOLD, 150); ok(o.every((f) => f.v[0] === o[0].v[0] && f.v[1]), "calm: a question is simply open");
      await p.fill("#weight", "180"); await low(p); const f = await film(p, "document.querySelector('#form [type=submit]').click()", RESULT, 200); ok(f.every((x) => x.v.n === f[0].v.n && x.v.n > 1000 && x.v.o === 1), "calm: the result is simply there");
      const g = await film(p, "document.querySelectorAll('[data-name=hours] button')[3].click()", RESULT, 100); ok(g.every((x) => x.v.hidden), "calm: an old result is simply gone"); await p.context().close();
    })(),
  ]);
  await browser.close(); console.log(`calc-motion: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
