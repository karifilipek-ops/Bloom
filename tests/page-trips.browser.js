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
    // The tool's title starts out of sight behind the panel's top edge: while it is still faint it never stands on home's own header. (The Index's and the rank tool's stand over a graph, above the panel: the tagline check below is the one for them.)
    const gaps = [], peeks = []; let pg = null;
    const riding = () => document.getAnimations().map((a) => a.effect && a.effect.pseudoElement).filter(Boolean);
    // While the two wordmarks blend, the star and the word of one lie on those of the other; and the page's title and the home
    // page's tagline never show through each other (above the panel, where nothing covers them).
    let ghost = 0, both = 0, tab = null;      // tab: how solid Back to all tools is near the end of the trip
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
      const nav = document.querySelector(".site-header .nav");      // hidden but for a keyboard, it is one pixel wide
      const ride = nav && nav.offsetWidth > 1 && document.getAnimations().find((a) => a.effect && a.effect.pseudoElement === "::view-transition-group(navtab)"), far = ride ? ride.effect.getComputedTiming().progress : 0;
      if (far > .85 && far < 1) tab = +getComputedStyle(document.documentElement, "::view-transition-group(navtab)").opacity;
      if (r.includes("::view-transition-group(bm-surface)")) {
        pg = pg || (r.map((x) => (x.match(/^::view-transition-group\((page-(?!home\)).+)\)$/) || [])[1]).filter(Boolean))[0];
        const g = pg ? at(pg).top - at("bm-surface").bottom : NaN;
        if (isFinite(g)) gaps.push(Math.round(g));
        if (r.includes("::view-transition-group(bm-title)") && !document.querySelector("body.sx") && !document.documentElement.classList.contains("bm-a-sx") && !(r.includes("::view-transition-group(bm-lede2)") && parseFloat(getComputedStyle(document.documentElement, "::view-transition-group(bm-lede2)").height) > 100)) { const o = +getComputedStyle(document.documentElement, "::view-transition-group(bm-title)").opacity; if (o > .03 && o < .3) peeks.push(Math.round(at("bm-surface").top - at("bm-title").top)); }
      }
      requestAnimationFrame(gap);
    };
    requestAnimationFrame(gap);
    e.viewTransition.finished.then(() => setTimeout(() => {
      const end = document.documentElement.classList.contains("home") || location.pathname === "/" ? gaps[0] : gaps[gaps.length - 1];
      if (ghost > 1.5) t.off.push("the two wordmarks lie " + ghost.toFixed(1) + "px apart as they blend: two words show");
      if (both > .15) t.off.push("the title and the tagline show through each other, both at " + both.toFixed(2));
      if (t.kind === "A" && tab !== null && tab < .8) t.off.push("Back to all tools is only " + tab.toFixed(2) + " solid as the trip ends: it pops in");
      if (t.kind === "A" && gaps.length < 5) t.off.push("what is below the first panel was not measured (" + gaps.length + " frames)");
      if (gaps.length && Math.min(...gaps) < end - 3) t.off.push("what is below the first panel starts " + Math.round(end - Math.min(...gaps)) + "px too high, behind the panel");
      if (Math.max(...peeks) > 16) t.off.push("the title shows " + Math.max(...peeks) + "px above the panel's edge while it is still fading: on top of home's header");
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

// The tracker's card on the move (it is drawn in two pieces while its chart grows with the scroll, and the card's own box is
// see-through then): on every frame the surface is opaque, with an edge and a lip, and it is the card's at the card's end of
// the trip. __hold walks the trip through from end to end and then stops it at one moment (ms), for a picture.
const SOLID = () => addEventListener("pagereveal", (e) => {
  if (!e.viewTransition) return;
  const at = sessionStorage.getItem("__hold"), t = window.__solid = { frames: 0, bad: [], ends: [], held: false, done: false }; sessionStorage.removeItem("__hold");
  const ink = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { ink.clearRect(0, 0, 1, 1); ink.fillStyle = "#000"; ink.fillStyle = c; ink.fillRect(0, 0, 1, 1); return [...ink.getImageData(0, 0, 1, 1).data]; };
  const look = () => {
    const c = getComputedStyle(document.documentElement, "::view-transition-group(bm-surface)"), lip = c.boxShadow.match(/^(.*?\)) 0px ([\d.]+)px/);
    return { bg: rgba(c.backgroundColor), edge: rgba(c.borderTopColor), w: parseFloat(c.borderTopWidth), lip: rgba(lip ? lip[1] : "transparent"), drop: lip ? +lip[2] : 0, opacity: +c.opacity };
  };
  const mine = () => document.getAnimations().filter((a) => a.effect && (/^::view-transition/.test(a.effect.pseudoElement || "") || a.effect.target.closest(".brand-mark, .brand > h1")));
  const check = () => {
    const l = look(), foot = document.querySelector(".wt-trend .wt-foot"); t.frames++; t.ends = [t.ends[0] || l, l];
    if (l.bg[3] < 255 || l.edge[3] < 255 || l.w < .9 || l.lip[3] < 255 || l.drop < 3.9 || l.opacity < 1) t.bad.push(JSON.stringify(l));
    if (foot && getComputedStyle(foot).boxShadow !== "none") t.bad.push("its lower piece draws a second edge and lip inside it");
  };
  const step = () => {
    if (t.done) return;
    if (mine().some((a) => a.effect.pseudoElement === "::view-transition-group(bm-surface)")) check();
    requestAnimationFrame(step);
  };
  e.viewTransition.ready.then(() => requestAnimationFrame(() => {
    if (at !== null) { const to = (ms) => mine().forEach((a) => { a.pause(); a.currentTime = ms; }); for (let ms = 0; ms < 1000; ms += 40) { to(ms); check(); } to(+at); window.__go = () => mine().forEach((a) => a.play()); requestAnimationFrame(() => requestAnimationFrame(() => { t.held = true; })); }
    step();
  }), () => { t.bad.push("no trip"); t.held = t.done = true; });
  e.viewTransition.finished.then(() => { t.done = true; });
});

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
  // The tracker's card: in and back by every way there is, from the top and with the chart grown by the scroll.
  const TRACKER = "/trending-weight-tracker/", NOSTARS = ".wt-trend .sky-pane { visibility: hidden !important; }";      // the stars behind the card twinkle and move by themselves
  const card = async (width) => {
    // (a browser of its own: with several pages on the move in one, Chromium now and then leaves a trip's pictures blank, any tool's)
    const own = await chromium.launch(), tag = `${TRACKER}, its card at ${width}px`, ctx = await own.newContext(width < 500 ? { viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await serve(ctx); const p = await ctx.newPage(), eye = await browser.newPage(); await p.addInitScript(SOLID);
    // how many pixels of two pictures of the card are plainly different (smoothing is not)
    const differ = (a, b) => eye.evaluate(async ([a, b]) => { let wide = 0; const read = async (d) => { const i = new Image(); i.src = "data:image/png;base64," + d; await i.decode(); const c = document.createElement("canvas"); c.width = wide = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
      const A = await read(a), B = await read(b), W = wide; let n = 0;      // each pixel with its eight neighbours: letters smoothed another way are the same letters, a piece 1px off or missing is not
      const H = A.length / 4 / W, near = (D, x, y, k) => { let t = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) t += D[((y + j) * W + x + i) * 4 + k]; return t / 9; };
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if ([0, 1, 2].some((k) => Math.abs(near(A, x, y, k) - near(B, x, y, k)) > 24)) n++; return n; }, [a.toString("base64"), b.toString("base64")]);
    const box = () => p.evaluate(() => { const c = document.querySelector(".wt-trend").getBoundingClientRect(), f = document.querySelector(".wt-trend .wt-foot").getBoundingClientRect(); return { x: Math.round(c.left), y: Math.round(c.top), width: Math.round(c.width), height: Math.round(f.bottom - c.top) + 5 }; });
    const wait = (f) => p.waitForFunction(f, null, { timeout: 15000 });
    const end = async (what, white) => {      // the surface through the whole trip, and at the card's end of it
      const t = await p.evaluate(() => window.__solid), l = t.ends[white === "last" ? 1 : 0];
      count(t.frames > 25 && !t.bad.length, `${tag}, ${what}: the moving card is opaque, with its edge and its lip, on every frame (${t.frames} frames)\n        ` + t.bad.slice(0, 3).join("\n        "));
      count(!!l && l.bg.every((v, i) => Math.abs(v - [29, 27, 46, 255][i]) <= 2), `${tag}, ${what}: the moving card is the card's own night where it meets it (${l && l.bg})`);
    };
    const into = async (what, go) => {        // held on its last frame, then let go: the real card takes over and nothing changes
      await p.evaluate(() => sessionStorage.setItem("__hold", "999.9")); await go(); await wait(() => window.__solid && window.__solid.held && document.querySelector(".wt-foot"));
      await p.addStyleTag({ content: NOSTARS }); await p.waitForTimeout(400); const clip = await box(), a = await p.screenshot({ clip });
      await end(what, "last"); await p.evaluate(() => window.__go && window.__go()); await wait(() => window.__solid.done); await p.waitForTimeout(500);
      const n = await differ(a, await p.screenshot({ clip })); count(n < 40, `${tag}, ${what}: nothing changes when the real card takes over (${n} pixels do)`);
    };
    const home = async (what, y, go) => {     // held on its first frame: the card is as it stood on the page being left
      await p.addStyleTag({ content: NOSTARS }); await p.evaluate(() => scrollTo(0, 90)); await p.waitForTimeout(200);      // (a page never scrolled has its chart smoothed another way, in the same place)
      await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(500); const clip = await box(), a = await p.screenshot({ clip });
      await p.evaluate(() => {
        sessionStorage.setItem("__hold", "0"); sessionStorage.removeItem("__leaving");
        // the page being left stays on screen until the home page is ready: its card still has to be whole there
        addEventListener("pageswap", () => { const c = document.querySelector(".wt-trend"), f = c.querySelector(".wt-foot"), s = getComputedStyle(c, "::before"), solid = (x) => !/, 0\)|transparent/.test(x);
          const body = s.boxShadow !== "none" && parseFloat(s.borderBottomWidth) > 0 && solid(s.borderBottomColor) ? c.getBoundingClientRect().bottom - parseFloat(getComputedStyle(c).borderBottomWidth) - parseFloat(s.bottom) : -1e4;
          const foot = getComputedStyle(f).boxShadow !== "none" ? f.getBoundingClientRect().bottom : -1e4;
          sessionStorage.setItem("__leaving", Math.abs(Math.max(body, foot) - f.getBoundingClientRect().bottom)); });
      }); await go(); await wait(() => window.__solid && window.__solid.held && location.pathname === "/");
      const gap = await p.evaluate(() => parseFloat(sessionStorage.getItem("__leaving"))); count(gap <= 1, `${tag}, ${what}: the card keeps its bottom edge and lip on the page being left (${gap}px off)`);
      const n = await differ(a, await p.screenshot({ clip })); count(n < 40, `${tag}, ${what}: the first frame shows the card as it was (${n} pixels differ)`);
      await p.evaluate(() => window.__go && window.__go()); await wait(() => window.__solid.done); await end(what, "first"); await p.waitForTimeout(300);
    };
    const tap = () => p.evaluate((h) => document.querySelector(`main.home > .panel a[href="${h}"]`).click(), TRACKER), all = () => p.evaluate(() => document.querySelector(".site-header a.alltools").click());
    await p.goto(BASE + "/"); await p.waitForTimeout(1500);
    await into("in", tap); await home("Back to all tools", 0, all);
    await p.evaluate(() => scrollTo(0, 200)); await p.waitForTimeout(300);
    await into("in from a scrolled home", tap); await home("browser Back with the chart grown", 60, () => p.goBack()); await into("Forward to the grown chart", () => p.goForward());
    await home("Back to all tools with the chart grown", 60, all);
    await p.evaluate(() => sessionStorage.clear()); await p.goto(BASE + TRACKER); await p.waitForTimeout(1500); await home("home from a shared link", 0, all);
    // weigh-ins kept on this device: the "Saved on this device" box, as wide as the card, goes behind it without sticking out of its sides
    if (width < 500) {
      await p.evaluate(() => { localStorage.setItem("bm.weighins", JSON.stringify(Array.from({ length: 20 }, (x, i) => ({ date: new Date(Date.now() - (19 - i) * 864e5).toISOString().slice(0, 10), weight: 190 - i * .2, unit: "lb", tags: [], note: "" })))); sessionStorage.clear(); });
      await p.goto(BASE + TRACKER); await p.waitForTimeout(1500); await p.evaluate(() => sessionStorage.setItem("__hold", "500")); await all(); await wait(() => window.__solid && window.__solid.held && location.pathname === "/");
      const out = await p.evaluate(() => { const at = (n) => { const c = getComputedStyle(document.documentElement, "::view-transition-group(" + n + ")"), x = new DOMMatrixReadOnly(c.transform).e, side = parseFloat((c.clipPath.match(/^inset\(\S+ ([\d.]+)px/) || [])[1]) || 0; return [x + side, x + parseFloat(c.width) - side]; }; const box = at("bm-lede2"), card = at("bm-surface"); return Math.round(10 * Math.max(card[0] - box[0], box[1] - card[1])) / 10; });
      count(out <= 0, `${tag}, home from weigh-ins on this device: the box above the card stays within its sides (${out}px out)`);
      await p.evaluate(() => window.__go && window.__go()); await wait(() => window.__solid.done); await end("home from weigh-ins on this device", "first");
    }
    await own.close(); await eye.close();
  };
  // Browser Forward while the scripts take their time: the page's own first-visit entrance must not play under the trip (it left
  // every piece 16px off, and the page jumped when the trip ended).
  const slow = async (path, tries = 0) => {
    const tag = path + ", browser Forward with very late scripts", ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }), p = await ctx.newPage(); let late = 0;
    await serve(ctx); await p.route(/\/assets\/js\/weight-tracker\.js/, async (r) => { await new Promise((f) => setTimeout(f, late)); await r.fallback().catch(() => {}); });
    await p.addInitScript(WATCH); const done = () => p.waitForFunction(() => window.__trip && window.__trip.done, null, { timeout: 15000 });
    await p.goto(BASE + "/"); await p.waitForTimeout(1500); await p.click(`main.home > .panel a[href="${path}"]`); await p.waitForURL("**" + path); await done(); await p.goBack(); await done();
    late = 2000; await p.goForward(); await done(); const t = await p.evaluate(() => window.__trip);
    if (tries < 2 && t.off.length && t.off.every((m) => /below the first panel was not measured/.test(m))) { await ctx.close(); again.push([path, 0, 0, () => slow(path, tries + 1)]); return; }      // too few frames to judge, as in run
    count(t.kind === "A" && !t.off.length, `${tag}: every piece lands where the page has it (${t.kind})\n        ` + t.off.join("\n        "));
    await ctx.close();
  };
  if (list.includes(TRACKER) && (!only || TRACKER.includes(only)) && !(part[0] > 1)) jobs.push([TRACKER, 0, 390, card], [TRACKER, 0, 1280, card], [TRACKER, 0, 0, () => slow(TRACKER)]);
  // On a phone's own screen (a phone widens the page when anything pokes past its side, and the browser then drops the
  // trip; a narrow computer window doesn't): into a calculator and the index, and back, at the sizes people have. And on a computer.
  if (!only && !(part[0] > 1)) for (const w of [320, 360, 393, 412, 430, 1280]) for (const path of ["/protein-calculator-1/", "/supplement-research-index/"]) jobs.push([path, 0, w]);
  const go = (j) => (typeof j[3] === "function" ? j[3](j[2]) : run(j)).catch((e) => count(false, j[0] + ": " + e.message.split("\n")[0]));
  await Promise.all([0, 1, 2, 3].map(async () => { let j; while ((j = jobs.shift())) await go(j); }));
  while (again.length) { const j = again.shift(); console.log("  again, too few frames to judge: " + j[0]); await go(j); }
  await browser.close();
  console.log(`page-trips: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
