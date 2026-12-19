// The photo page at its limits (F5): 1,205 dates and 3,600 photos read 500 rows at a time, links signed in batches of
// 100 or fewer and only near what's shown, and a scrubber that updates the frame in place, fast, at 4x CPU throttling.
//   BASE=http://localhost:8765 node tests/photos-scale.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;

const signBodies = (ctx) => { const out = []; ctx.on("request", (r) => { if (r.method() === "POST" && /\/storage\/v1\/object\/sign\/progress-photos$/.test(r.url().split("?")[0])) { try { out.push(JSON.parse(r.postData() || "{}").paths || []); } catch (e) { out.push([]); } } }); return out; };
// every link the page asks for: its lifetime (expiresIn, seconds) from each sign request's body, batch or single
const signTTLs = (ctx) => { const out = []; ctx.on("request", (r) => { if (r.method() === "POST" && /\/storage\/v1\/object\/sign\//.test(r.url())) { try { out.push(JSON.parse(r.postData() || "{}").expiresIn); } catch (e) { out.push(null); } } }); return out; };
const token = (src) => { const m = /[?&]token=(\d+)/.exec(src || ""); return m ? +m[1] : 0; };
// polls fn until it returns something truthy, or ms pass (then the last value)
const until = async (fn, ms) => { let v; for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) { v = await fn(); if (v) return v; } return v; };
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

(async () => {
  const b = await chromium.launch();

  // ---------- 150 dates: the first load signs only the thumbnails near the selected date ----------
  {
    let bodies = null;
    const sessions = [], photos = [];
    for (let i = 0; i < 150; i++) { sessions.push([i, "s" + i]); photos.push(["s" + i, "front", "fig0.jpg"]); }
    const { ctx, p } = await H.open(b, { path: "/progress-photos/", sessions, photos, wait: 3000, before: async (c) => { bodies = signBodies(c); } });
    const thumbs = new Set([].concat(...bodies).filter((x) => /_t\.jpg$/.test(x)));
    ok(thumbs.size > 0 && thumbs.size <= 21, "signing: with 150 dates the first load signs 21 thumbnails or fewer [" + thumbs.size + "]");
    ok(bodies.every((x) => x.length <= 100), "signing: every createSignedUrls request asks for 100 paths or fewer");
    const shown = await p.$$eval(".pp-thumbs img", (l) => l.filter((i) => { const r = i.getBoundingClientRect(), L = i.closest(".pp-thumbs").getBoundingClientRect(); return r.right > L.left && r.left < L.right; }).map((i) => !!i.getAttribute("src")));
    ok(shown.length > 0 && shown.every(Boolean), "signing: every thumbnail in the timeline's view has its link [" + shown.length + "]");
    // scrolling the timeline signs the thumbnails it brings into view
    await p.$eval(".pp-thumbs", (l) => { l.scrollLeft = 0; }); await sleep(1200);
    const first = await p.$eval('.pp-th[data-id="s149"] img', (i) => !!i.getAttribute("src"));
    const thumbs2 = new Set([].concat(...bodies).filter((x) => /_t\.jpg$/.test(x)));
    ok(first && thumbs2.has(H.UID + "/s149_front_t.jpg") && thumbs2.size < 60, "signing: scrolling to the oldest dates signs their thumbnails as they come into view [" + thumbs2.size + "]");
    await ctx.close();
  }

  // ---------- without IntersectionObserver every thumbnail is signed at once, still 100 paths or fewer per request ----------
  {
    let bodies = null;
    const sessions = [], photos = [];
    for (let i = 0; i < 150; i++) { sessions.push([i, "s" + i]); photos.push(["s" + i, "front", "fig0.jpg"]); }
    const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/", sessions, photos, wait: 0, init: "delete window.IntersectionObserver;", before: async (c) => { bodies = signBodies(c); } });
    const all = await until(async () => (await p.$$eval(".pp-thumbs img", (l) => l.length && l.every((i) => !!i.getAttribute("src")))), 15000);
    await db.idle();
    const thumbs = new Set([].concat(...bodies).filter((x) => /_t\.jpg$/.test(x)));
    ok(all && thumbs.size === 150, "signing: with no IntersectionObserver all 150 thumbnails are signed and shown [" + thumbs.size + "]");
    ok(bodies.length >= 2 && bodies.every((x) => x.length <= 100), "signing: with no IntersectionObserver the 150 thumbnails go in requests of 100 paths or fewer [" + bodies.map((x) => x.length).join(",") + "]");
    ok(!errors.length, "signing: no IntersectionObserver, no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- links that expire while their thumbnails are out of view are signed again before they're used ----------
  {
    let ttls = null;
    const sessions = [], photos = [];
    for (let i = 0; i < 150; i++) { sessions.push([i, "s" + i]); photos.push(["s" + i, "front", "fig0.jpg"]); }
    const init = () => { window.__imgErr = []; document.addEventListener("error", (e) => { if (e.target && e.target.tagName === "IMG") window.__imgErr.push(e.target.getAttribute("src") || ""); }, true); };
    const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/", sessions, photos, wait: 3000, init, before: async (c) => { ttls = signTTLs(c); await c.clock.install(); } });
    const inView = () => p.$$eval(".pp-thumbs img", (l) => l.filter((i) => { const r = i.getBoundingClientRect(), L = i.closest(".pp-thumbs").getBoundingClientRect(); return r.right > L.left && r.left < L.right; }).map((i) => i.dataset.path));
    const seen0 = new Set(await inView());
    const signedOff = await p.$$eval(".pp-thumbs img", (l) => l.filter((i) => { const r = i.getBoundingClientRect(), L = i.closest(".pp-thumbs").getBoundingClientRect(); return i.getAttribute("src") && !(r.right > L.left && r.left < L.right); }).length);
    // 11 minutes pass without scrolling: every link signed at load (tokens up to T) has expired. The links renewed by
    // the 8-minute refresh on the way (tokens after T) are 3 minutes old and still valid.
    await db.idle(); const T = db.signSeq;
    await p.clock.fastForward("11:00"); await sleep(800); await db.idle(); await sleep(200);
    const mark = db.log.length;
    await p.evaluate(() => { window.__imgErr = []; });
    // scroll the timeline back to the oldest dates: first a jump of 300 px (past the thumbnails signed at load, faster
    // than the timeline's look-ahead), then 150 px at a time; each time, look at once (before any new link can have
    // arrived) and again once it has settled
    let stale = [], pending = [], shown = new Set(), steps = 0;
    for (let left = await p.$eval(".pp-thumbs", (l) => l.scrollLeft); ; ) {
      left = Math.max(0, left - (steps ? 150 : 300)); steps++;
      const now = await p.$eval(".pp-thumbs", (l, x) => { l.scrollLeft = x; const L = l.getBoundingClientRect(); return [].filter.call(l.querySelectorAll("img"), (i) => { const r = i.getBoundingClientRect(); return r.right > L.left && r.left < L.right; }).map((i) => ({ path: i.dataset.path, src: i.getAttribute("src") || "" })); }, left);
      now.forEach((x) => { if (!seen0.has(x.path) && x.src && token(x.src) <= T) stale.push(x.path.replace(/^.*\//, "") + "@" + token(x.src)); });
      await sleep(250);
      const later = await p.$eval(".pp-thumbs", (l) => { const L = l.getBoundingClientRect(); return [].filter.call(l.querySelectorAll("img"), (i) => { const r = i.getBoundingClientRect(); return r.right > L.left && r.left < L.right; }).map((i) => ({ path: i.dataset.path, src: i.getAttribute("src") || "" })); });
      later.forEach((x) => { if (seen0.has(x.path)) return; shown.add(x.path); if (!x.src) pending.push(x.path); else if (token(x.src) <= T) stale.push(x.path.replace(/^.*\//, "") + "@" + token(x.src)); });
      if (left === 0 || steps > 80) break;
    }
    const oldGets = db.log.slice(mark).filter((l) => /^GET .*\/object\/sign\/progress-photos\/.*[?&]token=(\d+)/.test(l) && +/token=(\d+)/.exec(l)[1] <= T);
    const imgErr = await p.evaluate(() => window.__imgErr);
    ok(signedOff > 0 && shown.size > 100 && shown.has(H.UID + "/s149_front_t.jpg"), "expiry: the test scrolls from the newest dates to the oldest, past thumbnails signed at load but out of view [" + signedOff + " signed out of view, " + shown.size + " newly shown]");
    ok(!stale.length && !oldGets.length, "expiry: 11 minutes in, every thumbnail that comes into view shows only a link issued after the load (renewed at 8 minutes or signed after the 11), never an expired one from the load, and none is fetched [" + stale.slice(0, 6).join(",") + (oldGets.length ? "; fetched " + oldGets.length + " old" : "") + "]");
    ok(!pending.length, "expiry: every thumbnail scrolled into view has its new link once it settles [" + pending.length + " without]");
    ok(!imgErr.length, "expiry: no image error event fired [" + imgErr.length + "]");
    ok(ttls.length > 0 && ttls.every((x) => typeof x === "number" && x > 0 && x <= 600), "expiry: every sign request asks for a link that lives 600 seconds or less [" + [...new Set(ttls)].join(",") + " over " + ttls.length + "]");
    ok(!errors.length, "expiry: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- 1,205 dates and 3,600 photos at maxRows 500 ----------
  {
    let bodies = null;
    const sessions = [], photos = [], angles = ["front", "side", "back"];
    for (let i = 0; i < 1205; i++) sessions.push([i, "s" + i]);
    for (let i = 0; i < 1205; i++) angles.forEach((a) => { if (photos.length < 3600 && !(a === "back" && i >= 1190)) photos.push(["s" + i, a, "fig0.jpg"]); });
    const { ctx, p, errors } = await H.open(b, { path: "/progress-photos/", desktop: true, sessions, photos, wait: 6000, dbOpts: { maxRows: 500 }, before: async (c) => { bodies = signBodies(c); } });
    const st = await p.evaluate(() => { const s = window.BMPhotos.state(); return { sel: s.sel, n: s.sessions.length, ph: s.photos.length }; });
    ok(photos.length === 3600 && st.n === 1205 && st.ph === 3600, "scale: all 1,205 dates and 3,600 photos are loaded through 500-row pages [" + st.n + ", " + st.ph + "]");
    const date = await H.text(p, ".pp-date");
    const today = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d), true), H.iso(0));
    ok(st.sel === "s0" && date === today, "scale: the newest date is selected and shown [" + date + "]");
    ok((await p.$$eval(".pp-th", (l) => l.length)) === 1205, "scale: the timeline has 1,205 date buttons");
    ok((await p.getAttribute("[data-scrub]", "max")) === "1204", "scale: the scrubber's max is 1204");
    ok(bodies.length > 0 && bodies.every((x) => x.length <= 100), "scale: every createSignedUrls request asks for 100 paths or fewer [" + bodies.map((x) => x.length).join(",") + "]");

    // perf: 10 presses on the scrubber at 4x CPU throttling, timed to the frame: from the input event to a
    // requestAnimationFrame callback asked for once the update is in the page, so it runs on the next frame, after
    // the browser has done the style, layout and paint work the update caused
    const cdp = await ctx.newCDPSession(p);
    await p.evaluate(() => {
      window.__scrub = [];
      let t0 = 0, waiting = false;
      const inFrame = (n) => n.nodeType === 1 && (n.classList.contains("pp-frame") || !!n.querySelector(".pp-frame") || !!(n.closest && n.closest(".pp-frame")));
      document.addEventListener("input", (e) => { if (e.target.hasAttribute("data-scrub")) { t0 = performance.now(); waiting = true; } }, true);
      new MutationObserver((list) => {
        if (!waiting) return;
        if (list.some((m) => (m.type === "attributes" && inFrame(m.target)) || (m.type === "childList" && [].some.call(m.addedNodes, inFrame)))) {
          waiting = false;
          const start = t0;
          requestAnimationFrame(() => { window.__scrub.push({ ms: performance.now() - start, alt: [].map.call(document.querySelectorAll(".pp-viewer .pp-frame .pp-img"), (i) => i.alt).join(" | ") }); });
        }
      }).observe(document.getElementById("photos"), { subtree: true, attributes: true, attributeFilter: ["src", "alt"], childList: true });
    });
    async function scrub(key) {
      // the page's own elements, to see whether scrubbing redraws them (it shouldn't: it updates them in place)
      await p.evaluate(() => { window.__scrub = []; window.__kept = { range: document.querySelector("[data-scrub]"), thumbs: document.querySelector(".pp-thumbs"), viewer: document.querySelector(".pp-viewer") }; });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      let kept = true;
      for (let i = 0; i < 10; i++) {
        await p.keyboard.press(key);
        await p.waitForFunction((n) => window.__scrub.length > n, i, { timeout: 5000 }).catch(() => {});
        await sleep(60);
        kept = kept && await p.evaluate(() => document.activeElement.hasAttribute("data-scrub"));
      }
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      const res = await p.evaluate(() => window.__scrub);
      const same = await p.evaluate(() => { const k = window.__kept; return k.range === document.querySelector("[data-scrub]") && k.thumbs === document.querySelector(".pp-thumbs") && k.viewer === document.querySelector(".pp-viewer") && k.range.isConnected; });
      return { res, ms: res.map((x) => x.ms), alts: new Set(res.map((x) => x.alt)), kept, same };
    }
    await p.focus("[data-scrub]");
    await p.keyboard.press("Home"); await sleep(800);
    const view = await scrub("ArrowRight");
    ok(view.res.length === 10 && view.alts.size === 10, "perf: each of 10 ArrowRight presses updates the frame (10 different photos) [" + view.res.length + ", " + view.alts.size + "]");
    ok(view.res.length === 10 && median(view.ms) < 50, "perf: at 4x CPU throttling the frame updates in under 50 ms per step (median), timed to the next frame [" + view.ms.map((x) => x.toFixed(1)).join(", ") + "]");
    ok(view.kept, "perf: focus stays on the scrubber the whole time");
    ok(view.res.length === 10 && view.same, "scrub: the scrubber, the timeline and the viewer are updated in place, not drawn again");
    const v = await p.$eval("[data-scrub]", (r) => +r.value);
    ok(v === 10 && (await p.$eval('.pp-th[aria-pressed="true"]', (x) => x.dataset.id)) === "s1194", "scrub: the range and the pressed thumbnail follow (index 10, the 11th oldest date)");

    // compare: the same, scrubbing the later date (oldest on the left, newest on the right)
    await p.click('[data-act="compare"]'); await sleep(1200);
    await p.focus("[data-scrub]"); await sleep(300);
    const cmp = await scrub("ArrowLeft");
    console.log("  compare scrubbing at 4x CPU throttling, ms per step to the next frame: " + cmp.ms.map((x) => x.toFixed(1)).join(", ") + " (median " + (cmp.ms.length ? median(cmp.ms).toFixed(1) : "-") + ")");
    ok(cmp.res.length === 10 && cmp.alts.size === 10, "perf: compare: each of 10 presses updates the later photo (10 different dates) [" + cmp.res.length + ", " + cmp.alts.size + "]");
    ok(cmp.res.length === 10 && median(cmp.ms) < 50, "perf: compare: at 4x CPU throttling the frame updates in under 50 ms per step (median), timed to the next frame [" + cmp.ms.map((x) => x.toFixed(1)).join(", ") + "]");
    ok(cmp.kept, "perf: compare: focus stays on the scrubber the whole time");
    ok(cmp.res.length === 10 && cmp.same, "scrub: compare: the scrubber, the timeline and the viewer are updated in place, not drawn again");
    const cs = await p.evaluate(() => { const c = window.BMPhotos.state().cmp; return { a: c.a, b: c.b }; });
    const cv = await p.$eval("[data-scrub]", (r) => +r.value);
    ok(cv === 1194 && cs.b === "s10" && cs.a === "s1204" && (await p.$eval('.pp-th[aria-pressed="true"]', (x) => x.dataset.id)) === "s10", "compare: the range, the later date and the pressed thumbnail follow (index 1194, 10 dates back) [" + cv + ", " + JSON.stringify(cs) + "]");
    // a full draw (switching the angle in Compare, after the timing above) finds each date's photos through the index,
    // not by searching the whole photo list once per date: the number of photo-list reads stays a small multiple of the
    // 3,600 photos (a search per date would be about 1,205 x 3,600)
    const draw = await p.evaluate(async () => {
      const S = window.BMPhotos.state(), list = S.photos; let reads = 0;
      S.photos = new Proxy(list, { get(t, k, r) { if (typeof k === "string" && /^\d+$/.test(k)) reads++; return Reflect.get(t, k, r); } });
      try {
        document.querySelector('.pp-viewer [data-act="cangle"][data-v="side"]').click();
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return { reads, thumbs: document.querySelectorAll(".pp-th").length, pressed: document.querySelector('.pp-viewer [data-act="cangle"][aria-pressed="true"]').dataset.v };
      } finally { S.photos = list; }
    });
    ok(draw.thumbs === 1205 && draw.pressed === "side" && draw.reads > 0 && draw.reads <= 4 * 3600, "scale: a full draw at 1,205 dates reads the photo list at most 4 times over (the per-date index), not once per date [" + draw.reads + " reads]");
    ok(!errors.length, "scale: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
