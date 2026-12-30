// Browser test: the page trip from the home page into every tool, and back, measured against one another.
//   npm ci, then node tests/page-trips.browser.js
// A tool passes when the trip carries every piece of its first panel to exactly where the page then has it, even when its
// scripts arrive late (a phone on a mobile network shows the page before they have run). Run it before anything with a new
// or changed first screen goes live; tools/motion/film.js makes frame sheets of the same trips to look at.
const { chromium } = require("playwright");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io";
// The pages come from this folder but under the live address, so they behave as they do for visitors (accounts off, the
// "coming soon" tiles). Nothing leaves the computer: every other request, analytics included, is refused.
const serve = async (ctx) => ctx.route("**/*", async (r) => {
  const u = new URL(r.request().url());
  if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort();
  const f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : "");
  await (fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" })).catch(() => {});
});
let pass = 0, fail = 0;
const count = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// In the page, as the transition starts: where each named piece will come to rest. After it: where the page really has it.
const WATCH = () => {
// The wordmark: the copy of the old page's that fades out on the new page has the old one's shape, or two words show side by side.
const mark = (m) => { const l = m.getBoundingClientRect(), k = m.offsetWidth ? l.width / m.offsetWidth : 1; return [...m.children].filter((c) => !c.matches(".bm-source")).flatMap((c) => { const r = c.getBoundingClientRect(); return [(r.left - l.left) / k, r.width / k]; }).map((n) => Math.round(n * 10) / 10); };
addEventListener("pageswap", () => { const m = document.querySelector("main.home > .brand > h1, .site-header .brand-mark, main[data-sri-page] .wordmark"); if (m) sessionStorage.setItem("__mark", JSON.stringify(mark(m))); });
addEventListener("pagereveal", (e) => {
  if (!e.viewTransition) return;
  const t = window.__trip = { kind: "", rest: {}, off: [], done: false };
  const box = (r) => [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10);
  const named = () => [...document.querySelectorAll("body *")].filter((n) => /^bm-/.test(n.style.viewTransitionName));
  e.viewTransition.ready.then(() => {
    t.kind = document.documentElement.classList.contains("bm-a") ? "A" : "plain";
    const pieces = named().map((n) => ({ n, name: n.style.viewTransitionName, was: box(n.getBoundingClientRect()) }));
    requestAnimationFrame(() => {        // handoff.js has set everything moving by now
      const src = document.querySelector(".bm-source"), was = JSON.parse(sessionStorage.getItem("__mark") || "null");
      if (!src || !was) t.off.push("the wordmark's outgoing copy was not measured"); else { const is = mark(src); if (is.some((v, i) => Math.abs(v - was[i]) > 1.2)) t.off.push("the wordmark leaves shaped " + was + ", but fades out as " + is + ": two words show"); }
      const riding = new Set(document.getAnimations().map((a) => a.effect && a.effect.pseudoElement).filter(Boolean));
      pieces.forEach((p) => { if (!riding.has("::view-transition-group(" + p.name + ")")) t.off.push(p.name + " never moves: it sits on top of the page being left"); });
    });
    // What sits below the first panel never slides in behind it: on every frame it is at least as far below the panel's bottom edge as it ends up.
    const at = (g) => { const c = getComputedStyle(document.documentElement, "::view-transition-group(" + g + ")"), m = new DOMMatrixReadOnly(c.transform === "none" ? "" : c.transform); return { top: m.f, bottom: m.f + parseFloat(c.height) }; };
    const gaps = []; let pg = null;
    const riding = () => document.getAnimations().map((a) => a.effect && a.effect.pseudoElement).filter(Boolean);
    // While the two wordmarks blend, the star and the word of one lie on those of the other; and the page's title and the home
    // page's tagline never show through each other (above the panel, where nothing covers them).
    let ghost = 0, both = 0;
    const layers = (r) => {
      const s = document.querySelector(".bm-source"), o = s ? +getComputedStyle(s).opacity : 0;
      if (o > .05 && o < .95 && s.children.length === 2) for (const i of [0, 1]) { const a = s.children[i].getBoundingClientRect(), b = s.parentNode.children[i].getBoundingClientRect(); ghost = Math.max(ghost, Math.abs(a.left - b.left), Math.abs(a.right - b.right)); }
      const g = (n) => "::view-transition-group(" + n + ")";
      if (r.includes(g("bm-tag")) && r.includes(g("bm-title"))) {
        const a = at("bm-tag"), b = at("bm-title"), op = (n) => +getComputedStyle(document.documentElement, g(n)).opacity;
        if (a.top < b.bottom && b.top < a.bottom && Math.max(a.top, b.top) < at("bm-surface").top) both = Math.max(both, Math.min(op("bm-tag"), op("bm-title")));
      }
    };
    const gap = () => {
      if (t.done) return;
      const r = riding(); layers(r);
      if (r.includes("::view-transition-group(bm-surface)")) {
        pg = pg || (r.map((x) => (x.match(/^::view-transition-group\((page-(?!home\)).+)\)$/) || [])[1]).filter(Boolean))[0];
        const g = pg ? at(pg).top - at("bm-surface").bottom : NaN;
        if (isFinite(g)) gaps.push(Math.round(g));
      }
      requestAnimationFrame(gap);
    };
    requestAnimationFrame(gap);
    e.viewTransition.finished.then(() => setTimeout(() => {
      const end = document.documentElement.classList.contains("home") || location.pathname === "/" ? gaps[0] : gaps[gaps.length - 1];
      if (ghost > 1.5) t.off.push("the two wordmarks lie " + ghost.toFixed(1) + "px apart as they blend: two words show");
      if (both > .15) t.off.push("the title and the tagline show through each other, both at " + both.toFixed(2));
      if (t.kind === "A" && gaps.length < 5) t.off.push("what is below the first panel was not measured (" + gaps.length + " frames)");
      if (gaps.length && Math.min(...gaps) < end - 3) t.off.push("what is below the first panel starts " + Math.round(end - Math.min(...gaps)) + "px too high, behind the panel");
      pieces.forEach((p) => {
        const is = box(p.n.getBoundingClientRect());
        if (p.name === "bm-hicon") { is[1] = p.was[1]; }                                       // it floats
        if (is.some((v, i) => Math.abs(v - p.was[i]) > 1.5)) t.off.push(p.name + " lands at " + p.was + ", then jumps to " + is);
      });
      t.done = true;
    }, 900));
  }).catch(() => { t.kind = "skipped"; t.done = true; });
});
};

(async () => {
  const browser = await chromium.launch();
  const list = await (async () => { const c = await browser.newContext(), p = await c.newPage(); await serve(c); await p.goto(BASE + "/"); await p.waitForTimeout(500); const l = await p.$$eval("main.home > .panel a[href]", (a) => a.filter((x) => !x.hidden && x.origin === location.origin).map((x) => x.pathname)); await c.close(); return l; })();
  const only = process.argv[2], part = (process.argv[3] || "").split("/").map(Number);      // a path, or "" and 1/2 for half the tools
  const jobs = []; list.filter((x, i) => !part[1] || i % part[1] === part[0] - 1).forEach((path) => { for (const late of [0, 700]) if (!only || path.includes(only)) jobs.push([path, late]); });
  // A busy machine can draw too few frames of a trip to judge it. That says nothing about the page, so the visit is made again
  // on its own once the rest are done, up to twice. A trip that never gets measured still fails, and so does anything seen wrong.
  const again = [];
  const run = async ([path, late, phone, tries = 0]) => {
    const seen = []; let thin = false; const ok = (c, m) => seen.push([c, m]);
    const ctx = await browser.newContext(phone > 700 ? { viewport: { width: phone, height: 900 }, deviceScaleFactor: 1 } : phone ? { viewport: { width: phone, height: 740 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }), p = await ctx.newPage(), tag = path + (late ? " with late scripts" : "") + (phone ? " on a " + phone + "px " + (phone > 700 ? "screen" : "phone") : "");
    await serve(ctx);
    // late: the icons, and every script but what every page loads in its <head> and for its header and sky
    if (late) await p.route(/\/assets\/(js\/(?!handoff|layout|sky|analytics|auth)[^?]*\.m?js|icons\/[^?]*\.svg)/, async (r) => { await new Promise((f) => setTimeout(f, late)); await r.fallback().catch(() => {}); });
    await p.addInitScript(WATCH);
    await p.goto(BASE + "/"); await p.waitForTimeout(2500);
    const tile = p.locator(`main.home > .panel a[href="${path}"]`); await tile.scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
    const trip = async (what) => {
      await p.waitForFunction(() => window.__trip && window.__trip.done, null, { timeout: 15000 }).catch(() => {});
      const t = await p.evaluate(() => window.__trip || { kind: "none", off: [] });
      if (t.off.length === 1 && /below the first panel was not measured/.test(t.off[0])) thin = true;
      ok(t.kind === "A", `${tag}, ${what}: the shared trip runs (${t.kind})`);
      ok(!t.off.length, `${tag}, ${what}: every piece lands where the page has it\n        ` + t.off.join("\n        "));
    };
    const logo = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-home").replace(/\s/g, "")), homeLogo = await logo();
    await Promise.all([p.waitForURL("**" + path), tile.click()]); await trip("in");
    // the copy of the home wordmark that flies is drawn by the tool's own page, and the index has its own stylesheet
    const toolLogo = await logo(); ok(toolLogo === homeLogo, `${tag}: it knows the home wordmark's size (${toolLogo || "none"}, home ${homeLogo})`);
    const goHome = async (what) => { const home = p.locator(".site-header a.alltools, main[data-sri-page] a.alltools").first(); await Promise.all([p.waitForURL(BASE + "/", { timeout: 8000 }), home.dispatchEvent("click")]); await trip(what); };
    if (!late) {
      await goHome("back");
      // opened from a shared link, then home: the home page starts at its top, and the tile can be below the screen
      await p.evaluate(() => sessionStorage.clear()); await p.goto(BASE + path); await p.waitForTimeout(1200); await goHome("home from a shared link");
    }
    await ctx.close();
    if (thin && tries < 2 && seen.filter(([c]) => !c).every(([, m]) => /below the first panel was not measured/.test(m))) return again.push([path, late, phone, tries + 1]);
    seen.forEach(([c, m]) => count(c, m));
  };
  // On a phone's own screen (a phone widens the page when anything pokes past its side, and the browser then drops the
  // trip; a narrow computer window doesn't): into a calculator and the index, and back, at the sizes people have. And on a computer.
  if (!only && !(part[0] > 1)) for (const w of [320, 360, 393, 412, 430, 1280]) for (const path of ["/protein-calculator-1/", "/supplement-research-index/"]) jobs.push([path, 0, w]);
  await Promise.all([0, 1, 2, 3].map(async () => { let j; while ((j = jobs.shift())) await run(j).catch((e) => count(false, j[0] + ": " + e.message.split("\n")[0])); }));
  while (again.length) { const j = again.shift(); console.log("  again, too few frames to judge: " + j[0]); await run(j).catch((e) => count(false, j[0] + ": " + e.message.split("\n")[0])); }
  await browser.close();
  console.log(`page-trips: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
