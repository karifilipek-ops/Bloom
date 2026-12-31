// The members tab bar (P11): its glyphs, sizing and selected state, and how fast a tab switch shows the next screen.
//   1. Glyphs: the tool icon family. Weight and Habits are assets/icons/weight.svg and habit.svg path for path; Profile
//      and Calculators are drawn on the same 992-unit box with the same 80-unit round-capped stroke.
//   2. Layout at 390, 375 and 360 wide, and with a 34 px home indicator (CDP Emulation.setSafeAreaInsetsOverride):
//      four equal cells, every label whole inside its cell, 48 px hit boxes (tests/lib/hitbox.js), the bar the same
//      height on all four screens (every member page is viewport-fit=cover), its tabs clear of the home indicator.
//   3. The selected tab, not by colour alone: aria-current on it only, the indicator behind its glyph with a Midnight
//      Ink edge (>= 3:1 against the bar), its label Midnight Ink, the others Dusk Ink.
//   4. A tap answers at once: the indicator and label move to the tapped tab within TAP_MS, before the next page loads.
//   5. Speed: at 390 x 844 with the CPU slowed 4x (CDP Emulation.setCPUThrottlingRate), from the tap to the first frame
//      that shows the next tab's header, five runs per tab pair: every median under SWITCH_MS, the header there in the
//      next page's first rendered frame, and no tab bar trip runs the Profile <-> Weight card grow.
//   6. Reduced motion: the indicator jumps (no transition) and the page change has no running animation.
//   7. One motion: whichever way a tab is reached (the bar, the home tile, the wordmark, Back), the next page's
//      indicator starts where the last page's had got to and arrives on the same clock as the two screens, which push
//      edge to edge in the direction of the tabs. A changed mind, a trip called off, a scrolled page, a first visit, a
//      browser without page transitions, and the character's room all hold together.
// Budgets (measured 2026-12-22 in a cloud session at 4x, medians of 5): tap -> header 324-755 ms after this change
// (Profile > Weight 699-755, the slowest pair; 923 in a run beside two other suites), against 1,642 ms for Profile >
// Weight before it (the card grow kept Weight's header hidden). SWITCH_MS = 1,300 is ~1.4x the slowest median seen,
// for CI's slower runners, and still under the old 1,642; the first-frame and no-grow checks catch that regression
// whatever the machine. The indicator moved 75-110 ms after the tap (one or two frames at 4x); TAP_MS = 250 allows
// CI's slower frames.
// Synthetic data on the in-memory stand-in (tests/members-harness.js). Needs the site served on BASE.
// Run: node tests/members-tabs.browser.js   (shard 'flows' in tests/run-browser.js; SERIAL: it measures timings)
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const { member, SEEDS, day } = require("./members-harness");
const { hitbox } = require("./lib/hitbox");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const step = async (fn) => { try { await fn(); } catch (e) { ok(false, "threw: " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RATE = 4, RUNS = 5, SWITCH_MS = 1300, TAP_MS = 250;
const TABS = { profile: ["/profile/", "#profile .mb-hero"], weight: ["/trending-weight-tracker/", "#tracker .wt-head h1"], habits: ["/habits/", "#habits .mb-title"], calc: ["/", "main.home h1"] };
const ORDER = ["profile", "weight", "habits", "calc"];
const ICONS = path.join(__dirname, "..", "assets", "icons");
const fileD = (f) => /\sd="([^"]+)"/.exec(fs.readFileSync(path.join(ICONS, f), "utf8"))[1];
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

// an allowlisted tester (four tabs) with a habit, so every screen has its real content
const seed = () => { const s = SEEDS.established(); s.habits = [{ id: "h1", user_id: "U", name: "Read", kind: "binary", cadence: "daily", start_date: day(30), archived_at: null, archived_on: null, sort_order: 1 }];
  s.habit_revisions = [{ habit_id: "h1", user_id: "U", effective_from: day(30), target: 1, days: 127 }]; s.habit_entries = []; return s; };

// WCAG contrast of two rgb() colours
function contrast(a, b) {
  const L = (c) => { const v = (c.match(/[\d.]+/g) || []).slice(0, 3).map((x) => { x = +x / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// the bar as drawn: cells, labels, glyphs, the indicator
const barState = (p) => p.evaluate(() => {
  const bar = document.querySelector("nav.mb-tabs"); if (!bar) return null;
  const br = bar.getBoundingClientRect(), pill = bar.querySelector(".mb-pill"), pr = pill.getBoundingClientRect(), ps = getComputedStyle(pill);
  return { bar: { top: br.top, h: br.height, bottom: br.bottom, pb: parseFloat(getComputedStyle(bar).paddingBottom), bg: getComputedStyle(bar).backgroundColor },
    pill: { x: pr.left, y: pr.top, w: pr.width, h: pr.height, bg: ps.backgroundColor, edge: ps.boxShadow, vis: ps.visibility },
    tabs: [...bar.querySelectorAll("a.mb-tab")].map((a) => { const r = a.getBoundingClientRect(), s = a.querySelector(".mb-tslot").getBoundingClientRect(), l = a.querySelector("span:last-child"), lr = l.getBoundingClientRect(), svg = a.querySelector("svg");
      return { label: l.textContent, href: a.getAttribute("href"), cur: a.getAttribute("aria-current"), to: a.classList.contains("mb-to"), x: r.left, w: r.width, h: r.height, bottom: r.bottom,
        slot: { x: s.left, y: s.top, w: s.width, h: s.height }, lab: { x: lr.left, r: lr.right, sw: l.scrollWidth, cw: l.clientWidth }, color: getComputedStyle(a).color,
        svg: { vb: svg.getAttribute("viewBox"), w: svg.getBoundingClientRect().width, color: getComputedStyle(svg).color } }; }) };
});

(async () => {
  const b = await chromium.launch();

  console.log("1. Glyphs: the tool icon family");
  await step(async () => {
    const m = await member(b, { seed, tester: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(3000);
    const g = await p.evaluate(() => [...document.querySelectorAll(".mb-tabs a.mb-tab svg")].map((s) => ({ vb: s.getAttribute("viewBox"), crisp: s.getAttribute("shape-rendering"),
      paths: [...s.querySelectorAll("path, circle, rect")].map((x) => ({ tag: x.tagName, d: x.getAttribute("d"), fill: x.getAttribute("fill") || x.parentNode.getAttribute("fill"),
        sw: x.getAttribute("stroke-width") || x.parentNode.getAttribute("stroke-width"), cap: x.getAttribute("stroke-linecap") || x.parentNode.getAttribute("stroke-linecap"), join: x.getAttribute("stroke-linejoin") || x.parentNode.getAttribute("stroke-linejoin") })) })));
    ok(g.length === 4 && g.every((x) => x.vb === "0 0 992 992" && !x.crisp), "four glyphs, every one on the tool icons' 992-unit box, none of them pixel art (no crispEdges)");
    ok(g[1].paths.length === 1 && g[1].paths[0].d === fileD("weight.svg") && g[1].paths[0].fill === "currentColor", "Weight is assets/icons/weight.svg's own path");
    ok(g[2].paths.length === 1 && g[2].paths[0].d === fileD("habit.svg") && g[2].paths[0].fill === "currentColor", "Habits is assets/icons/habit.svg's own path");
    for (const [i, n] of [[0, "Profile"], [3, "Calculators"]]) ok(g[i].paths.length >= 2 && g[i].paths.every((x) => x.sw === "80" && x.cap === "round" && x.join === "round" && x.fill === "none"),
      n + ": drawn in the family's 80-unit stroke with round caps and joins, no fills (" + g[i].paths.map((x) => x.tag).join(",") + ")");
    // the drawn ones measure like the traced ones: art centred in the box, the same height
    const meas = await p.evaluate(async () => {
      const out = [];
      for (const s of document.querySelectorAll(".mb-tabs a.mb-tab svg")) {
        const c = s.cloneNode(true); c.setAttribute("width", "992"); c.setAttribute("height", "992"); c.setAttribute("xmlns", "http://www.w3.org/2000/svg"); c.style.color = "#000";
        const img = new Image(); img.src = "data:image/svg+xml;base64," + btoa(new XMLSerializer().serializeToString(c).replace(/currentColor/g, "#000")); await img.decode();
        const cv = document.createElement("canvas"); cv.width = cv.height = 992; const x = cv.getContext("2d"); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, 992, 992).data, on = (i, j) => d[(j * 992 + i) * 4 + 3] > 128;
        let x0 = 992, y0 = 992, x1 = 0, y1 = 0; for (let j = 0; j < 992; j += 2) for (let i = 0; i < 992; i += 2) if (on(i, j)) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
        const runs = []; for (const q of [0.25, 0.4, 0.5, 0.6, 0.75]) { let run = 0; const j = Math.round(y0 + (y1 - y0) * q); for (let i = 0; i < 992; i++) { if (on(i, j)) run++; else if (run) { runs.push(run); run = 0; } } }
        runs.sort((a, b) => a - b); out.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, h: y1 - y0, thin: runs[Math.floor(runs.length / 2)] });
      }
      return out;
    });
    ok(meas.every((x) => Math.abs(x.cx - 496) <= 12 && Math.abs(x.cy - 496) <= 12 && x.h >= 840 && x.h <= 880),
      "all four: art centred in the box and 840-880 units tall, so they share one optical size (" + meas.map((x) => Math.round(x.cx) + "," + Math.round(x.cy) + " h" + x.h).join(" | ") + ")");
    ok(!m.errors.length, "glyphs: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("2-3. Layout, the home indicator and the selected state (390, 375, 360; 1280)");
  for (const width of [390, 375, 360, 1280]) {
    await step(async () => {
      const m = await member(b, { seed, tester: true, width, reduced: true }); const p = m.page;
      const cdp = await m.ctx.newCDPSession(p);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 34, left: 0, right: 0 } });
      const heights = [];
      for (const k of ORDER) {
        await p.goto(m.BASE + TABS[k][0]);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 34, left: 0, right: 0 } });   // per document
        await sleep(2600);
        const s = await barState(p); const vh = p.viewportSize().height;
        heights.push(Math.round(s.bar.h));
        ok(s.tabs.map((t) => t.label).join(",") === "Profile,Weight,Habits,Calculators", width + " " + k + ": the four tabs, labels kept");
        const cur = s.tabs.filter((t) => t.cur === "page");
        ok(cur.length === 1 && cur[0].href === TABS[k][0], width + " " + k + ": aria-current='page' on this screen's tab only");
        const ws = s.tabs.map((t) => t.w);
        ok(Math.max(...ws) - Math.min(...ws) < 1, width + " " + k + ": four equal cells (" + ws.map(Math.round).join(", ") + " px)");
        ok(s.tabs.every((t) => t.lab.sw <= t.lab.cw + 0.5 && t.lab.x >= t.x - 0.5 && t.lab.r <= t.x + t.w + 0.5), width + " " + k + ": every label whole and inside its own cell");
        ok(s.tabs.every((t) => Math.round(t.svg.w) === 26), width + " " + k + ": every glyph's box is 26 px");
        ok(s.bar.pb >= 34 && s.tabs.every((t) => t.bottom <= vh - 34 + 0.5) && Math.round(s.bar.bottom) === vh, width + " " + k + ": the bar reaches the bottom edge, its tabs end above the 34 px home indicator (padding " + s.bar.pb + ")");
        for (const t of s.tabs) { const h = await hitbox(p, `.mb-tabs a.mb-tab[href='${t.href}']`); if (h.w < 48 || h.h < 48) ok(false, width + " " + k + ": " + t.label + " hit box " + Math.round(h.w) + "x" + Math.round(h.h)); }
        ok(true, width + " " + k + ": every tab's hit box is at least 48x48");
        // selected, not by colour alone: the indicator sits behind the current glyph, with an Ink edge >= 3:1 against the bar
        const c = cur[0];
        ok(s.pill.vis === "visible" && Math.abs(s.pill.x + s.pill.w / 2 - (c.slot.x + c.slot.w / 2)) < 1 && Math.abs(s.pill.y - c.slot.y) < 1 && s.pill.w === 56 && s.pill.h === 32,
          width + " " + k + ": the 56x32 indicator sits behind the current tab's glyph");
        const edge = (/rgb\([^)]+\)/.exec(s.pill.edge) || [""])[0];
        ok(/inset/.test(s.pill.edge) && contrast(edge, s.bar.bg) >= 3, width + " " + k + ": the indicator's edge is " + edge + ", " + contrast(edge, s.bar.bg).toFixed(1) + ":1 against the bar");
        ok(c.color === "rgb(29, 27, 46)" && s.tabs.filter((t) => t !== c).every((t) => t.color === "rgb(77, 81, 112)"), width + " " + k + ": current label Midnight Ink, the others Dusk Ink");
        ok(s.tabs.every((t) => t.svg.color === "rgb(77, 81, 112)"), width + " " + k + ": every glyph Dusk Ink (#4d5170), the tool icons' colour");
      }
      ok(heights.every((h) => h === heights[0]), width + ": the bar is the same height on all four screens (" + heights.join(", ") + " px)");
      ok(!m.errors.length, width + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    });
  }

  console.log("4. A tap answers at once, before the next page has loaded (CPU " + RATE + "x)");
  await step(async () => {
    const m = await member(b, { seed, tester: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(3000);
    // hold the next page's document, so whatever moves before it arrives was this page answering the tap
    await p.route(/\/trending-weight-tracker\/$/, async (r) => { await sleep(1200); r.fallback(); });
    const cdp = await m.ctx.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
    // what the page shows is written down every frame (Playwright can't read a page whose next document is on its way)
    await p.evaluate(() => {
      const bar = document.querySelector(".mb-tabs"), pill = bar.querySelector(".mb-pill"), x0 = pill.getBoundingClientRect().left;
      bar.addEventListener("click", (e) => { const t = e.timeStamp; let answered = null;
        const f = () => { const to = bar.querySelector(".mb-tab.mb-to"), pr = pill.getBoundingClientRect(), w = bar.querySelector(".mb-tab[href='/trending-weight-tracker/']"), sl = w.querySelector(".mb-tslot").getBoundingClientRect();
          if (answered == null && to) answered = performance.now() - t;
          sessionStorage.setItem("__held", JSON.stringify({ ms: performance.now() - t, answered, stays: Math.abs(pr.left - x0) < 1, to: w.classList.contains("mb-to"), color: getComputedStyle(w).color,
            cur: (bar.querySelector(".mb-tab[aria-current='page']") || {}).getAttribute("href") }));
          requestAnimationFrame(f); };
        requestAnimationFrame(f); }, true);
    });
    const bx = await p.locator(".mb-tab[href='/trending-weight-tracker/']").boundingBox();
    await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await p.waitForURL("**/trending-weight-tracker/", { timeout: 10000 });
    const h = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__held") || "null"));
    ok(h && h.answered > 0 && h.answered < TAP_MS, "Weight's label answers " + (h && Math.round(h.answered)) + " ms after the tap (under " + TAP_MS + " ms)");
    ok(h && h.ms > 700 && h.stays && h.to && h.color === "rgb(29, 27, 46)", "the last frame of Profile, " + (h && Math.round(h.ms)) + " ms after the tap (the next page was held): Weight's label Midnight Ink, the indicator still with the screen it belongs to (it travels with the screens, never ahead)");
    ok(h && h.cur === "/profile/", "aria-current stayed on Profile until the next page was there (it was still the page shown)");
    await p.waitForURL("**/trending-weight-tracker/", { timeout: 10000 }); await sleep(1500);
    const s2 = await barState(p);
    ok(s2.tabs.find((t) => t.cur === "page").href === "/trending-weight-tracker/" && !s2.tabs.some((t) => t.to), "on Weight: aria-current on Weight, nothing left over from the trip");
    ok(!m.errors.length, "tap: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("5. Tap to the next tab's header, CPU " + RATE + "x, 390 x 844, " + RUNS + " runs per pair");
  await step(async () => {
    const m = await member(b, { seed, tester: true, width: 390, height: 844 }); const p = m.page;
    await m.ctx.addInitScript((TABS) => {
      window.__BM_GROW_LOG = [];
      const key = Object.keys(TABS).find((k) => TABS[k][0] === location.pathname); if (!key) return;
      const vis = (e) => { const r = e.getBoundingClientRect(); if (!(r.height > 0 && r.top < innerHeight && r.bottom > 0)) return false;
        for (let x = e; x; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity < 0.5) return false; } return true; };
      const t0 = +sessionStorage.getItem("__tap") || 0; let n = 0;
      const tick = () => { n++; const e = [...document.querySelectorAll(TABS[key][1])].find(vis);
        if (e) { sessionStorage.setItem("__seen", JSON.stringify({ key, ms: t0 ? performance.timeOrigin + performance.now() - t0 : null, frame: n })); return; }
        if (n < 900) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      document.addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest("a.mb-tab")) sessionStorage.setItem("__tap", String(performance.timeOrigin + performance.now())); }, true);
    }, TABS);
    // every screen once, so each has its last view (as a member moving between tabs has)
    await p.goto(m.BASE + "/profile/"); await sleep(3000);
    for (const k of ["weight", "habits", "calc", "profile"]) { await p.click(`.mb-tab[href='${TABS[k][0]}']`); await sleep(2500); }
    const cdp = await m.ctx.newCDPSession(p);
    const res = {}, frames = {}; let grows = 0;
    for (let r = 0; r < RUNS; r++) {
      for (let i = 0; i < ORDER.length; i++) {
        const from = ORDER[i], to = ORDER[(i + 1) % ORDER.length], pair = from + " > " + to;
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
        await p.evaluate(() => { sessionStorage.removeItem("__seen"); sessionStorage.removeItem("__tap"); });
        const bx = await p.locator(`.mb-tab[href='${TABS[to][0]}']`).boundingBox();
        await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.mouse.up();
        let seen = null; const t = Date.now();
        while (Date.now() - t < 15000) { seen = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__seen") || "null")).catch(() => null); if (seen && seen.key === to) break; await sleep(50); }
        (res[pair] = res[pair] || []).push(seen && seen.key === to && seen.ms != null ? Math.round(seen.ms) : null);
        (frames[pair] = frames[pair] || []).push(seen ? seen.frame : null);
        await sleep(1800);
        grows += await p.evaluate(() => (window.__BM_GROW_LOG || []).length + document.querySelectorAll(".mb-grow").length);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }); await sleep(400);
      }
    }
    for (const pair in res) {
      const md = med(res[pair]);
      ok(res[pair].every((x) => x != null) && md != null && md < SWITCH_MS, pair + ": tap to the header on screen, median " + md + " ms (under " + SWITCH_MS + "; runs " + res[pair].join(", ") + ")");
      ok(frames[pair].every((f) => f === 1), pair + ": the header is there in the next page's first rendered frame (frames " + frames[pair].join(",") + ")");
    }
    ok(grows === 0, "no tab bar trip ran the Profile <-> Weight card grow (" + grows + " grow frames)");
    console.log("timings: " + JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, med(v)]))));
    ok(!m.errors.length, "switching: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("6. Reduced motion: the indicator jumps, nothing animates between screens");
  await step(async () => {
    const m = await member(b, { seed, tester: true, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await sleep(3000);
    await p.route(/\/trending-weight-tracker\/$/, async (r) => { await sleep(800); r.fallback(); });
    const bx = await p.locator(".mb-tab[href='/trending-weight-tracker/']").boundingBox();
    await p.evaluate(() => {
      const bar = document.querySelector(".mb-tabs"), pill = bar.querySelector(".mb-pill");
      bar.addEventListener("click", () => { const f = () => { if (bar.querySelector(".mb-tab.mb-to")) { sessionStorage.setItem("__rm", JSON.stringify({ tr: getComputedStyle(pill).transitionDuration,
        anims: document.getAnimations().filter((a) => a.playState === "running" && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest(".mb-tabs")).length })); return; } requestAnimationFrame(f); }; requestAnimationFrame(f); }, true);
    });
    await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await p.waitForURL("**/trending-weight-tracker/", { timeout: 10000 });
    const r = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__rm") || "null"));
    ok(r && /^0s(, 0s)*$/.test(r.tr) && r.anims === 0, "the indicator has no transition and nothing in the bar animates (" + JSON.stringify(r) + ")");
    const vt = await p.evaluate(() => new Promise((res) => requestAnimationFrame(() => res(document.getAnimations().filter((a) => a.playState === "running" && /view-transition/.test(String(a.effect && a.effect.pseudoElement))).map((a) => a.effect.pseudoElement)))));
    ok(!vt.length, "arriving on Weight: no view-transition animation running (" + vt.join(", ") + ")");
    ok(!m.errors.length, "reduced motion: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("7. One motion: the indicator and the screens travel together");
  // On every page: where the indicator was on its last frame, and what each frame of an arrival shows.
  const WATCH = () => {
    const pill = () => { const e = document.querySelector(".mb-pill"); return e ? e.getBoundingClientRect().left : null; };
    addEventListener("pagehide", () => sessionStorage.setItem("__left", JSON.stringify({ path: location.pathname, x: pill(), moving: document.querySelectorAll(".mb-pill").length && document.querySelector(".mb-pill").getAnimations().length })));
    // the character: where he is as the real room is made, and as its page is left
    let R; Object.defineProperty(window, "BMRoom", { configurable: true, get: () => R, set: (v) => { const mount = v.mount; R = Object.assign({}, v, { mount: function () { const r = mount.apply(v, arguments), s = r._state(); window.__spot = [s.x, s.y].map(Math.round).join();
      addEventListener("pagehide", () => { const e = r._state(); sessionStorage.setItem("__spot", [e.x, e.y].map(Math.round).join()); }); return r; } }); } });
    const t = window.__trip = { frames: [], vt: false, done: false };
    addEventListener("pagereveal", (e) => {
      if (!e.viewTransition) { t.done = true; return; }
      t.vt = true; const de = document.documentElement;
      const x = (p) => { const s = getComputedStyle(de, p); return s.transform && s.transform !== "none" ? new DOMMatrixReadOnly(s.transform).e : 0; };
      const frame = () => {
        if (t.done) return;
        const as = document.getAnimations(), ps = as.map((a) => a.effect && a.effect.pseudoElement).filter(Boolean), slide = as.find((a) => a.animationName === "mb-go-in" && /\(page-/.test(a.effect.pseudoElement)), pa = as.find((a) => a.animationName === "mb-go-pill");
        const nw = ps.find((p) => /^::view-transition-new\(page-/.test(p)), old = ps.find((p) => /^::view-transition-old\(page-/.test(p));
        const cv = document.querySelector("canvas.pf-room-cv"); let blank = false;
        if (cv && !cv.style.background) { const d = document.createElement("canvas"); d.width = d.height = 1; const c = d.getContext("2d"); c.drawImage(cv, cv.width / 2, cv.height / 2, 1, 1, 0, 0, 1, 1); blank = !c.getImageData(0, 0, 1, 1).data[3]; }
        t.frames.push({ held: de.classList.contains("mb-hold"), pill: pill() == null ? null : pill() + x("::view-transition-new(mb-pill)"), nw: nw && x(nw), old: old && x(old), st: slide && slide.currentTime, len: slide && slide.effect.getComputedTiming().endTime, pt: pa && pa.currentTime, head: ps.some((p) => /mb-head-(in|out)/.test(p)), blank });
        requestAnimationFrame(frame);
      };
      e.viewTransition.ready.then(() => requestAnimationFrame(frame), () => {});
      const end = () => setTimeout(() => { t.done = true; }, 60); e.viewTransition.finished.then(end, end);
    });
  };
  const left = (p) => p.evaluate(() => ({ cls: document.documentElement.className, way: document.documentElement.style.getPropertyValue("--mb-way"), to: document.querySelectorAll(".mb-to").length,
    pill: document.querySelector(".mb-pill").getBoundingClientRect().left, slot: document.querySelector(".mb-tab[aria-current='page'] .mb-tslot").getBoundingClientRect(),
    main: document.querySelector("main:not(.hb-main)").getBoundingClientRect().left, names: [...document.querySelectorAll("[style*='view-transition-name']")].map((e) => e.style.viewTransitionName).filter((n) => /^mb-|brand/.test(n)) }));
  const atRest = (s) => Math.abs(s.pill + 28 - (s.slot.x + s.slot.width / 2)) < 1 && !s.to && !/mb-go/.test(s.cls) && !s.way && !s.names.length && Math.abs(s.main) < 1;
  const apart = (x) => x.pt == null && x.st >= x.len - 1 ? 0 : Math.abs((x.pt || 0) - x.st);      // (an indicator that has arrived is no longer in the list)
  // the trip a page has just been the far end of
  const trip = async (p, what, way, go, { scrolled } = {}) => {
    await go(); await p.waitForFunction(() => window.__trip && window.__trip.done && document.querySelector(".mb-pill"), null, { timeout: 15000 }).catch(() => {}); await sleep(250);
    const { t, l } = await p.evaluate(() => ({ t: window.__trip, l: JSON.parse(sessionStorage.getItem("__left") || "null") })), f = t.frames.filter((x) => x.nw != null && x.st != null), W = p.viewportSize().width;
    ok(f.length > 3 && Math.abs(f[0].pill - l.x) < 14 + 0.25 * Math.abs(f[f.length - 1].pill - l.x) && f.every((x, i) => !i || (f[f.length - 1].pill - l.x) * (x.pill - f[i - 1].pill) >= -0.5),
      what + ": the indicator goes on from where the last page had it (" + Math.round(l.x) + " > " + (f[0] && Math.round(f[0].pill)) + ") and only ever forward");
    ok(f.length && f.every((x) => apart(x) < 2), what + ": indicator and screens are on one clock (furthest apart " + Math.max(...f.map(apart)).toFixed(1) + " ms)");
    ok(f.length && f.every((x) => Math.sign(Math.round(x.nw)) !== -way && Math.abs(x.nw - x.old - way * W) < 1.5), what + ": the new screen comes from the " + (way > 0 ? "right" : "left") + ", edge to edge with the old one");
    ok(f.length && f.every((x) => x.head === !!scrolled), what + ": the header " + (scrolled ? "goes with its page" : "stays where it is"));
    ok(!t.frames.some((x) => x.blank), what + ": no frame has the character's room empty");
    ok(atRest(await left(p)), what + ": the indicator ends under its tab and nothing is left over from the trip");
  };
  const tap = (p, k) => () => p.click(`.mb-tab[href='${TABS[k][0]}']`), at = (k) => "**" + TABS[k][0];
  await step(async () => {
    const m = await member(b, { seed, tester: true, width: 390, phone: true }); const p = m.page; await m.ctx.addInitScript(WATCH);
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    for (const k of ["weight", "calc", "profile"]) { await p.click(`.mb-tab[href='${TABS[k][0]}']`); await sleep(2200); }     // each has its last view
    await trip(p, "Profile > Weight", 1, tap(p, "weight")); const was = await p.evaluate(() => sessionStorage.getItem("__spot"));
    // the real screen takes the copy's place whole: one page left, in its own place, its words cheap to move (Safari)
    await sleep(500); const one = await p.evaluate(() => { const r = document.querySelector("#tracker"), g = r.querySelectorAll(".mb-page"), c = getComputedStyle(g[0]); return { n: g.length, o: c.opacity, pos: c.position, ids: document.querySelectorAll("#wt-chart").length, held: r.classList.contains("mb-held"), text: getComputedStyle(r.querySelector(".wt-chart svg text")).textRendering }; });
    ok(one.n === 1 && one.o === "1" && one.pos === "relative" && one.ids === 1 && !one.held && one.text === "optimizespeed", "Weight: the real screen has replaced the copy (" + JSON.stringify(one) + ")");
    await trip(p, "Weight > Calculators", 1, tap(p, "calc"));
    ok(await p.evaluate(() => !document.querySelector(".tagline .caret, .typing") && !document.documentElement.classList.contains("loading")), "home arrives whole: it doesn't play its first-visit entrance after the slide");
    await trip(p, "Calculators > Profile", -1, tap(p, "profile"));
    await p.waitForFunction(() => window.__spot, null, { timeout: 5000 }).catch(() => {}); const now = await p.evaluate(() => window.__spot);
    ok(was && was === now, "the character stands where he was left (" + was + " > " + now + ")");
    await trip(p, "Back to Calculators", 1, () => p.goBack()); await trip(p, "Forward to Profile", -1, () => p.goForward());
    await trip(p, "Profile > Calculators", 1, tap(p, "calc"));
    const tile = "main.home > .panel a[href='/trending-weight-tracker/']";
    await trip(p, "the home tile > Weight", -1, () => p.click(tile)); await trip(p, "the wordmark > Calculators", 1, () => p.click(".site-header .brand-mark"));
    await p.evaluate(() => scrollTo(0, 300)); await sleep(300);
    await trip(p, "a scrolled home > Weight", -1, () => p.click(tile), { scrolled: true });
    // Back undoes a slide with a slide, never with the card's grow
    // another tab tapped while the screens are still sliding: that is where you go
    await tap(p, "profile")(); await p.waitForURL(at("profile")); await sleep(1800);
    const spot = await p.evaluate(() => { const r = document.querySelector(".mb-tab[href='/']").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    const sliding = p.waitForFunction((w) => location.pathname === w && document.documentElement.classList.contains("mb-go") && document.getAnimations().some((x) => x.animationName === "mb-go-in" && x.currentTime > 30), TABS.weight[0], { polling: "raf", timeout: 8000 });
    await tap(p, "weight")(); await sliding; await p.mouse.click(spot[0], spot[1]); await p.waitForURL(at("calc"), { timeout: 4000 }).catch(() => {}); await sleep(1500);
    ok(new URL(p.url()).pathname === TABS.calc[0], "a tab tapped while the screens slide is where you go (" + new URL(p.url()).pathname + ")");
    await tap(p, "profile")(); await p.waitForURL(at("profile")); await sleep(1800); await tap(p, "weight")(); await p.waitForURL(at("weight")); await sleep(1800);
    await trip(p, "Back to Profile", -1, () => p.goBack());
    ok(!m.errors.length, "one motion: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    const m = await member(b, { seed, tester: true, width: 390, phone: true }); const p = m.page; await m.ctx.addInitScript(WATCH);
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    // a page that is still busy drawing itself as it arrives: the slide waits for it, then runs whole (an iPhone showed it
    // half way across on its first frame: Tony's recording, 2026-12-30)
    await m.ctx.addInitScript(() => { if (!sessionStorage.getItem("__beBusy") || location.pathname !== "/trending-weight-tracker/") return; sessionStorage.removeItem("__beBusy"); addEventListener("pagereveal", (e) => { if (!e.viewTransition) return; let n = 0;
      e.viewTransition.ready.then(() => requestAnimationFrame(function f() { const t = performance.now(); while (performance.now() - t < 50); window.__busyTill = performance.now(); if (++n < 4) requestAnimationFrame(f); })); }); });
    await p.evaluate(() => sessionStorage.setItem("__beBusy", "1")); await trip(p, "a busy Weight", 1, tap(p, "weight"));
    const bz = await p.evaluate(() => window.__trip.frames), go = bz.find((x) => !x.held && x.st > 0);
    ok(bz.filter((x) => x.held).length >= 3 && bz.every((x) => !x.held || !x.st) && go && go.st < 60, "a busy page: nothing moves while it draws, then the slide sets off from its start (first moving frame at " + (go && Math.round(go.st)) + " of 380 ms)");
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    await p.route(/\/trending-weight-tracker\/$/, async (r) => { await sleep(1500); r.fallback().catch(() => {}); });
    // a next page that takes a moment: the indicator waits with the screen, and they set off together
    await trip(p, "a slow Weight", 1, tap(p, "weight"));
    const got = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__left")).x); ok(got < 30, "a slow Weight: the indicator stayed with the screen while the page loaded (at " + Math.round(got) + ")");
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    // a changed mind: Weight, then Calculators while Weight is still on its way
    await p.evaluate(() => { document.querySelector(".mb-tab[href='/trending-weight-tracker/']").click(); setTimeout(() => document.querySelector(".mb-tab[href='/']").click(), 300); });
    await p.waitForURL(m.BASE + "/", { timeout: 8000 }); await sleep(1500);
    ok(new URL(p.url()).pathname === "/" && atRest(await left(p)), "a second tab tapped while the first is still loading: that is where it goes");
    // a tab opened in a new browser tab or window: the page you stay on doesn't answer as if it were leaving
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    for (const [how, opts] of [["Ctrl", { modifiers: ["Control"] }], ["Shift", { modifiers: ["Shift"] }], ["middle", { button: "middle" }]]) {
      const before = m.ctx.pages(); await p.click(".mb-tab[href='/trending-weight-tracker/']", opts); await sleep(700);
      const st = await p.evaluate(() => ({ path: location.pathname, to: document.querySelectorAll(".mb-to").length, going: document.querySelector("nav.mb-tabs").dataset.going || "", lean: getComputedStyle(document.querySelector("main")).translate, pill: document.querySelector(".mb-pill").getAnimations().length }));
      ok(st.path === "/profile/" && !st.to && !st.going && st.lean === "none" && !st.pill && atRest(await left(p)), `a ${how} click on a tab: the page you stay on doesn't move and keeps its own tab selected (${JSON.stringify(st)})`);
      for (const q of m.ctx.pages()) if (!before.includes(q)) await q.close();
    }
    // called off (Stop): the indicator and the screen go back to where they are
    await p.evaluate(() => { document.querySelector(".mb-tab[href='/trending-weight-tracker/']").click(); setTimeout(() => window.stop(), 500); }); await sleep(1500);
    const s = await left(p); ok(atRest(s), "a trip that is stopped: the indicator goes back to the tab on screen");
    await tap(p, "profile")(); await p.waitForURL(at("profile"), { timeout: 8000 }); ok(true, "and the bar still works after it");
    ok(!m.errors.length, "changed minds: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });
  await step(async () => {
    // a browser without page transitions between documents
    const m = await member(b, { seed, tester: true, width: 390, phone: true }); const p = m.page;
    await p.route(/\/(day|members)\.css/, async (r) => { const f = path.join(__dirname, "..", new URL(r.request().url()).pathname); await r.fulfill({ contentType: "text/css", body: fs.readFileSync(f, "utf8").replace(/@view-transition\s*\{[^}]*\}/g, "") }); });
    await m.ctx.addInitScript(() => { delete Window.prototype.onpagereveal; delete window.onpagereveal; delete Document.prototype.startViewTransition;
      const add = window.addEventListener; window.addEventListener = function (t) { if (t !== "pagereveal" && t !== "pageswap") return add.apply(this, arguments); };
      const f = window.__f = [], tick = () => { const e = document.querySelector(".mb-pill"); if (e) f.push([e.getBoundingClientRect().left, document.querySelector("main").getBoundingClientRect().left]); if (f.length < 200) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await p.goto(m.BASE + "/profile/"); await sleep(2800);
    for (const [k, way] of [["calc", 1], ["profile", -1]]) {
      const from = await p.evaluate(() => document.querySelector(".mb-pill").getBoundingClientRect().left);
      await tap(p, k)(); await p.waitForURL(at(k)); await sleep(1500);
      const f = await p.evaluate(() => window.__f), s = await left(p);
      ok(f.length > 5 && Math.abs(f[0][0] - from) < 90 && f.some((x) => way * x[1] > 1) && f.every((x) => way * x[1] > -1) && atRest(s), "no page transitions: " + k + " still makes the end of the trip from its side (the indicator from " + Math.round(f[0][0]) + ")");
    }
    ok(!m.errors.length, "no page transitions: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
