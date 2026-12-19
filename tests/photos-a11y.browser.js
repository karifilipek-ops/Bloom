// Progress photos and measurements accessibility (F11): every control is a 48px target, axe-core (WCAG 2.2 AA tags)
// finds 0 violations, and nothing scrolls sideways at 320px.
//   (a) 48px: every visible control in each state, at 360, 390 and 1280 wide (tests/photos-harness.js targets48: the
//       hit box including ::before/::after, the label's box for a checkbox or radio).
//   (b) axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa): 0 violations in the same states, plus the invite screen
//       (not a member) and its delete confirm sheet.
//   (c) 320x568: document scrollWidth <= 320 in the viewer, compare, the upload sheet and the measurements sheet.
// States: empty, viewer, compare, the add sheet, the upload sheet with 3 items (one failed, one checking), the menu,
// edit date, the delete confirm, adjust, the camera (running, moving the lines, review), the measurements log,
// choose, history and detail (with its edit form and delete confirm), and 'Download all photos' in progress.
// The fake Supabase project is routed by Playwright; the camera is Chromium's fake camera.
//   BASE=http://localhost:8765 node tests/photos-a11y.browser.js
"use strict";
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;

const PHOTOS = { path: "/progress-photos/", sessions: [[H.D60, "s1"], [H.D30, "s2"]], photos: [["s1", "front", "fig0.jpg"], ["s1", "side", "fig1.jpg"], ["s2", "front", "fig1.jpg"]] };
const MS = [[56, 35.2], [28, 34.6], [0, 34.0]].map(([o, v]) => ({ kind: "waist", measured_on: H.iso(o), value: v, unit: "in", method: "navel" }));
const VIEWS = { 360: { width: 360, height: 780 }, 390: { width: 390, height: 844 }, 1280: { width: 1280, height: 900 } };
// the photo page's own content, its sheets and the camera; the measurements sheet
const SCOPE = ["#photos", "dialog[open]", ".cam"];
const file = (name) => ({ name, mimeType: "image/jpeg", buffer: H.img(name) });
const until = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(step); } return false; };
const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
// DESIGN.md's [Legacy] Comet Violet: the site footer's @trainbloom handle measures 3.79:1 (a listed accessibility gap in
// the shared footer, fixed only with Tony's approval, not on the photo pages). Every other node is checked.
const KNOWN_GAPS = [".site-footer .by-ig"];
const list = (a) => (a.length ? " (" + a.join("; ") + ")" : "");

// the two checks every state gets
// Controls whose 48px change waits on a screenshots-first approval (A3c: the photo and measurement controls; A11c:
// the consent sheet's links). On this tree they are still their old size: each one under 48px prints a NOTE, and every
// other control must be 48x48. An entry no tested control ever measures under 48px is stale and fails (end of run), so
// the list goes when the approved change lands.
const PENDING_48 = [
  ...[".pp-foot a", ".pp-seg button", ".pp-more", ".pp-scrub input", ".pp-div", ".pp-sl input",
    ".cam-b.sm", ".cam-pill", ".cam-hd", ".cam-link", ".pp-retry",
    ".ms-back", ".ms-link", ".ms-sheet .pf-x", ".ms-f input", ".ms-f select", ".ms-seg button", ".ms-inwrap input", ".ms-q",
    ".ms-radio", ".ms-editform input"].map((sel) => ({ sel, tag: "A3c" })),
  { sel: ".pp-consent .ms-note a", tag: "A11c" },
];
const pendingSeen = new Map();          // selector -> { under, total } across every state and width
async function check(p, label, o = {}) {
  await sleep(250);
  if (!o.noTargets) {
    const r = await H.targets48(p, o.scope || SCOPE, 48, PENDING_48);
    ok(!r.small.length, label + ": every control not waiting on A3c/A11c is at least 48x48" + list(r.small));
    if (r.pending.length) console.log("NOTE " + label + ": waiting on A3c/A11c (old size): " + r.pending.join("; "));
    for (const x of r.seen) { const c = pendingSeen.get(x.sel) || { under: 0, total: 0 }; c.total++; if (x.under) c.under++; pendingSeen.set(x.sel, c); }
  }
  const v = await H.axe(p, { include: [["html"]], exclude: KNOWN_GAPS.map((x) => [x]) }); ok(!v.length, label + ": axe-core finds 0 WCAG 2.2 AA violations" + list(v));
}
const noSideScroll = async (p, label) => { const w = await p.evaluate(() => document.documentElement.scrollWidth); ok(w <= 320, label + ": no horizontal scroll at 320px (scrollWidth " + w + ")"); };

(async () => {
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  for (const vw of [360, 390, 1280]) {
    const V = { viewport: VIEWS[vw] }, at = " @" + vw;
    console.log("width " + vw);

    { // empty
      const { ctx, p } = await H.open(b, Object.assign({ path: "/progress-photos/" }, V));
      ok(/No progress photos yet/.test(await H.text(p, "#photos")), "empty" + at + ": the empty state shows");
      await check(p, "empty" + at);
      await ctx.close(); }

    { // the 'Before your first photo' consent sheet (with the health paragraph), and the withdraw confirm (F10)
      const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, V, { dbOpts: { consent: false } }));
      await p.click('[data-act="add"]'); await sleep(300); await p.click('.pp-sheet [data-act="upload"]'); await sleep(600);
      ok(await p.isVisible("dialog.pp-consent .pp-chealth"), "consent sheet" + at + ": 'Before your first photo' is open with the health paragraph");
      await check(p, "consent sheet" + at);
      await p.click('dialog.pp-consent [data-act="c-no"]'); await sleep(300);
      for (let i = 0; i < 3 && (await p.$("dialog[open]")); i++) { await p.keyboard.press("Escape"); await sleep(250); }
      if (await p.$('[data-act="withdraw"]')) {
        await p.click('[data-act="withdraw"]'); await sleep(400);
        ok(await p.isVisible('[data-act="w-yes"]'), "withdraw confirm" + at + ": the withdraw sheet is open");
        await check(p, "withdraw confirm" + at);
      } else ok(false, "withdraw confirm" + at + ": the page has its 'Withdraw photo consent' button");
      await ctx.close(); }

    { // viewer, compare, menu, edit date, delete confirm, adjust, the add sheet
      const { ctx, p, errors } = await H.open(b, Object.assign({}, PHOTOS, V));
      await until(() => p.evaluate(() => { const i = document.querySelector("#photos .pp-img[src]"); return !!(i && i.complete); }), 4000);
      await check(p, "viewer" + at);
      await p.click('[data-act="compare"]'); await sleep(600);
      await check(p, "compare" + at);
      await p.click('[data-act="compare"]').catch(() => {}); await sleep(400);
      if (!(await p.$(".pp-more"))) { await p.goto(H.BASE + "/progress-photos/"); await sleep(2400); }
      await p.click(".pp-more"); await sleep(300);
      ok(await p.isVisible('[data-act="m-date"]'), "menu" + at + ": the menu is open");
      await check(p, "menu" + at);
      await p.click('[data-act="m-date"]'); await sleep(300);
      await check(p, "edit date" + at);
      await p.click('dialog[open] [data-act="sclose"]'); await sleep(300);
      await p.click(".pp-more"); await sleep(300); await p.click('[data-act="m-del-photo"]'); await sleep(300);
      ok(await p.isVisible('[data-act="del-yes"]'), "delete confirm" + at + ": the confirm is showing");
      await check(p, "delete confirm" + at);
      await p.click('dialog[open] [data-act="sclose"]'); await sleep(300);
      await p.click(".pp-more"); await sleep(300); await p.click('[data-act="m-adjust"]'); await sleep(400);
      ok(await p.isVisible('[data-act="adj-move"]'), "adjust" + at + ": the adjust sheet is open");
      await check(p, "adjust" + at);
      await p.goto(H.BASE + "/progress-photos/"); await sleep(2400);
      await p.click('[data-act="add"]'); await sleep(300);
      ok(await p.isVisible('.pp-sheet [data-act="camera"]'), "add sheet" + at + ": the add sheet is open");
      await check(p, "add sheet" + at);
      ok(!errors.length, "viewer flows" + at + ": no page errors" + list(errors));
      await ctx.close(); }

    { // the upload sheet: three items, one failed and one checking
      const db = H.seed(PHOTOS);
      db.failNext["storage-upload"] = 1;                                                                    // the first photo fails before it's saved
      db.failNext["rpc/save_progress_photo"] = { count: 1, status: 503, body: { message: "upstream unavailable" } };   // the next one: unknown, so it checks
      db.delay["progress_photo_sessions"] = { ms: 15000, count: 1 };                                        // and the check is slow
      const { ctx, p } = await H.open(b, Object.assign({ db }, PHOTOS, V));
      await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(200);
      await p.setInputFiles("input[data-files]", [file("fig0.jpg"), file("fig1.jpg"), file("fig2.jpg")]);
      await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length === 3 && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
      await check(p, "upload sheet, 3 items" + at);
      for (const [i, a] of [[0, "front"], [1, "side"], [2, "back"]]) await p.click('.pp-ui:nth-child(' + (i + 1) + ') [data-act="up-angle"][data-v="' + a + '"]').catch(() => {});
      for (let i = 1; i <= 3; i++) { const d = ".pp-ui:nth-child(" + i + ") input[name=up-date]"; if (!(await p.inputValue(d))) { await p.fill(d, H.iso(8 + i)); await p.dispatchEvent(d, "change"); } }
      await sleep(100);
      await p.click('[data-act="up-save"]');
      const got = await until(async () => { const s = await states(p); return s.includes("failed") && s.includes("checking"); }, 10000);
      ok(got, "upload sheet" + at + ": one item failed and one is checking (" + (await states(p)).join(", ") + ")");
      await check(p, "upload sheet, failed and checking" + at);
      await ctx.close(); }

    { // the camera: running, moving the lines, review
      const { ctx, p, errors } = await H.open(b, Object.assign({}, PHOTOS, V));
      await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]');
      await until(() => p.evaluate(() => { const v = document.querySelector(".cam video"); return !!(v && v.readyState >= 2); }), 8000);
      await check(p, "camera" + at);
      await p.click('[data-a="guides"]'); await sleep(200);
      await check(p, "camera guides menu" + at);
      await p.click('[data-a="g-move"]'); await sleep(300);
      ok(await p.isVisible(".cam-line-b"), "camera" + at + ": moving the lines shows the line buttons");
      await check(p, "camera moving lines" + at);
      await p.click('[data-a="g-done"]'); await sleep(200);
      while (!/Timer off/.test(await H.text(p, '[data-a="timer"]'))) await p.click('[data-a="timer"]');
      await p.click('[data-a="shutter"]'); await until(() => p.isVisible(".cam-shot"), 5000);
      await check(p, "camera review" + at);
      await p.click('[data-a="use"]'); await sleep(500);
      await check(p, "camera with a kept photo" + at);
      ok(!errors.length, "camera" + at + ": no page errors" + list(errors));
      await ctx.close(); }

    { // the measurements sheet: log, choose, history, detail (edit form, delete confirm)
      const { ctx, p, errors } = await H.open(b, Object.assign({ ms: MS }, V));
      await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
      await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600);
      ok(await p.isVisible("dialog.ms-sheet[open]"), "measurements" + at + ": the sheet opens");
      await p.click('[data-act="help"]').catch(() => {}); await sleep(100);
      await check(p, "measurements log" + at, { scope: ["dialog[open]"] });
      await p.click('[data-act="choose"]'); await sleep(200);
      await check(p, "measurements choose" + at, { scope: ["dialog[open]"] });
      await p.click('.ms-sheet [data-act="back"]'); await sleep(200);
      await p.click('[data-act="history"]'); await sleep(300);
      await check(p, "measurements history" + at, { scope: ["dialog[open]"] });
      await p.click('[data-act="detail"][data-k="waist"]'); await sleep(300);
      await check(p, "measurements detail" + at, { scope: ["dialog[open]"] });
      await p.click('.ms-ent [data-act="edit"]'); await sleep(200);
      await check(p, "measurements edit form" + at, { scope: ["dialog[open]"] });
      await p.click('[data-act="edit-cancel"]'); await sleep(200);
      await p.click('.ms-ent [data-act="del"]'); await sleep(200);
      ok(await p.isVisible(".ms-confirm"), "measurements" + at + ": the delete confirm shows");
      await check(p, "measurements delete confirm" + at, { scope: ["dialog[open]"] });
      ok(!errors.length, "measurements" + at + ": no page errors" + list(errors));
      await ctx.close(); }

    { // Download all photos, in progress
      const db = H.seed(PHOTOS); db.delay["storage-download"] = 1500;
      const { ctx, p } = await H.open(b, Object.assign({ db }, PHOTOS, V));
      await p.click(".pp-foot [data-act=zip]");
      ok(await until(async () => /Preparing/.test(await H.text(p, ".pp-zipst")), 5000), "download all" + at + ": the progress line shows");
      await check(p, "download all in progress" + at);
      await ctx.close(); }

    { // the invite screen (not a member) and its delete confirm sheet: axe
      const db = H.seed(PHOTOS); db.member = false;
      const { ctx, p } = await H.open(b, Object.assign({ db, wait: 2800 }, PHOTOS, V, { path: "/profile/" }));   // the members invite screen
      const btn = p.locator(".mb-invite [data-act=acct-delete]");
      ok((await btn.count()) === 1, "invite" + at + ": the invite screen shows with 'Delete my account and data'");
      await check(p, "invite screen" + at, { scope: [".mb-invite"], noTargets: true });
      await btn.click(); await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      ok(await p.isVisible("dialog.mb-sheet[open]"), "invite" + at + ": the delete confirm sheet opens");
      await check(p, "invite delete confirm" + at, { noTargets: true });
      await ctx.close(); }
  }

  console.log("320x568: no horizontal scroll");
  { const V = { viewport: { width: 320, height: 568 } };
    const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, V));
    await noSideScroll(p, "viewer");
    await p.click('[data-act="compare"]'); await sleep(600);
    await noSideScroll(p, "compare");
    await p.goto(H.BASE + "/progress-photos/"); await sleep(2400);
    await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(200);
    await p.setInputFiles("input[data-files]", [file("fig0.jpg"), file("fig1.jpg")]); await sleep(1500);
    await noSideScroll(p, "upload sheet");
    await ctx.close(); }
  { const { ctx, p } = await H.open(b, { ms: MS, viewport: { width: 320, height: 568 } });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600);
    await noSideScroll(p, "measurements sheet");
    await p.click('[data-act="history"]'); await sleep(300); await p.click('[data-act="detail"][data-k="waist"]'); await sleep(300);
    await noSideScroll(p, "measurements sheet, detail");
    await ctx.close(); }

  // A19: Save sits outside the scrolling area. In the upload sheet (3 photos) it is fully in view without scrolling; in
  // the measurements log no row control is ever under Save (elementFromPoint at each visible row control's centre is
  // that control) wherever the rows are scrolled, and axe's target-size rule finds nothing at any of those places.
  console.log("A19: Save outside the scrolling area");
  const saveInView = (s) => { const e = document.querySelector(s), d = e && e.closest("dialog[open]"); if (!d) return { ok: false, why: "no Save in an open sheet" };
    const r = e.getBoundingClientRect(), dr = d.getBoundingClientRect(), cs = getComputedStyle(d);
    const vis = { t: dr.top + parseFloat(cs.borderTopWidth), b: dr.bottom - parseFloat(cs.borderBottomWidth) };
    let clip = null; for (let a = e.parentElement; a && a !== d; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if (o === "auto" || o === "scroll" || o === "hidden") clip = a; }
    const cr = clip && clip.getBoundingClientRect();
    const inVp = r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, inDlg = r.top >= vis.t && r.bottom <= vis.b && d.scrollTop === 0;
    const inClip = !cr || (r.top >= cr.top && r.bottom <= cr.bottom);
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: inVp && inDlg && inClip && (top === e || e.contains(top)), why: "Save " + r.top.toFixed(0) + "-" + r.bottom.toFixed(0) + ", sheet " + vis.t.toFixed(0) + "-" + vis.b.toFixed(0) + ", viewport 0-" + innerHeight + (inClip ? "" : ", clipped by a scrolling area") }; };
  for (const vw of [390, 360]) {
    const V = { viewport: VIEWS[vw] }, at = " @" + vw + "x" + VIEWS[vw].height;
    { const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, V));
      await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(200);
      await p.setInputFiles("input[data-files]", [file("fig0.jpg"), file("fig1.jpg"), file("fig2.jpg")]);
      await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length === 3 && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
      await sleep(300);
      const r = await p.evaluate(saveInView, '[data-act="up-save"]');
      ok(r.ok, "A19 upload sheet, 3 photos" + at + ": Save is fully in view inside the sheet without scrolling (" + r.why + ")");
      await ctx.close(); }
    { const { ctx, p } = await H.open(b, Object.assign({ ms: MS }, V));
      await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
      await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600);
      const r0 = await p.evaluate(saveInView, ".ms-save");
      ok(r0.ok, "A19 measurements log" + at + ": Save is fully in view inside the sheet (" + r0.why + ")");
      const hidden = [], axeHits = [], seen = new Set();
      for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1, 0.5, 0.1]) {
        const r = await p.evaluate((f) => {
          const rows = document.querySelector("dialog[open] .ms-rows"); let sc = rows.parentElement;
          while (sc && sc.scrollHeight <= sc.clientHeight + 1) sc = sc.parentElement;
          if (!sc) return { pos: "nothing scrolls", hid: [], ids: [] };
          sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * f);
          const cr = sc.getBoundingClientRect(), hid = [], ids = [];
          for (const c of rows.querySelectorAll("input, button")) {
            const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
            if (y < Math.max(cr.top, 0) || y > Math.min(cr.bottom, innerHeight)) continue;          // scrolled out of view
            ids.push(c.id || c.dataset.k);
            const e = document.elementFromPoint(x, y);
            if (!(e === c || c.contains(e))) hid.push((c.id || c.getAttribute("aria-label")) + " under " + (e ? (e.className || e.tagName) : "nothing"));
          }
          return { pos: sc.className + " " + sc.scrollTop, hid, ids };
        }, f);
        await sleep(50);
        r.ids.forEach((x) => seen.add(x)); hidden.push(...r.hid.map((x) => x + " at " + r.pos));
        const v = await H.axe(p, { include: [["html"]], exclude: KNOWN_GAPS.map((x) => [x]) });
        axeHits.push(...v.filter((x) => /^target-size/.test(x)).map((x) => x + " at " + r.pos));
      }
      ok(!hidden.length && seen.size >= 6, "A19 measurements log" + at + ": no row control is under Save at any scroll position (" + seen.size + " controls checked" + list(hidden) + ")");
      ok(!axeHits.length, "A19 measurements log" + at + ": axe target-size finds nothing at any scroll position" + list(axeHits));
      // keyboard order as before the bar: from the last field, Tab reaches its help and then Save, before History
      await p.focus(".ms-row:last-child input"); const order = [];
      for (let i = 0; i < 6; i++) { await p.keyboard.press("Tab"); order.push(await p.evaluate(() => { const e = document.activeElement; return e.classList.contains("ms-save") ? "Save" : (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 22); })); }
      const iSave = order.indexOf("Save"), iHist = order.indexOf("History");
      ok(iSave >= 0 && (iHist < 0 || iSave < iHist), "A19 measurements log" + at + ": Tab from the last field reaches Save before History (" + order.join(" > ") + ")");
      // a re-render (opening a field's help) keeps the scrolling area where it was
      const kept = await p.evaluate(async () => {
        const rows = document.querySelector("dialog[open] .ms-rows"); let sc = rows.parentElement;
        while (sc && sc.scrollHeight <= sc.clientHeight + 1) sc = sc.parentElement;
        sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) / 2); const before = sc.scrollTop;
        const cr = sc.getBoundingClientRect();
        const q = [...rows.querySelectorAll('[data-act="help"]')].find((b) => { const r = b.getBoundingClientRect(); return r.top > cr.top && r.bottom < cr.bottom && b.getAttribute("aria-expanded") === "false"; });
        q.click(); await new Promise((r) => setTimeout(r, 150));
        const sc2 = document.querySelector("dialog[open] .ms-rows").parentElement.closest(".ms-scroll") || document.querySelector("dialog[open]");
        return { before, after: sc2.scrollTop, opened: !!document.querySelector("dialog[open] .ms-help") };
      });
      ok(kept.opened && Math.abs(kept.after - kept.before) <= 1, "A19 measurements log" + at + ": opening a field's help re-renders the sheet and keeps the scroll position (" + kept.before + " -> " + kept.after + ")");
      await ctx.close(); }
  }

  await b.close();
  // stale entries: every PENDING_48 selector must still match a control that measures under 48px somewhere
  const stale = PENDING_48.filter((x) => !(pendingSeen.get(x.sel) || {}).under).map((x) => x.tag + " " + x.sel + (pendingSeen.has(x.sel) ? " (all " + pendingSeen.get(x.sel).total + " at 48px or more)" : " (never seen)"));
  ok(!stale.length, "PENDING_48 has no stale entry: each still matches a control under 48px" + list(stale));
  t.done();
})().catch((e) => { console.error(e); process.exit(1); });
