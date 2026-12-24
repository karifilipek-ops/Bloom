// Progress photos and measurements accessibility (F11): every control is a 48px target, axe-core (WCAG 2.2 AA tags)
// finds 0 violations, and nothing scrolls sideways at 320px.
//   (a) 48px: every visible control in each state, at 360, 390 and 1280 wide (tests/photos-harness.js targets48: the
//       hit box including ::before/::after, the label's box for a checkbox or radio).
//   (b) axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa): 0 violations in the same states, plus the invite screen
//       (not a member) and its delete confirm sheet.
//   (c) 320x568: document scrollWidth <= 320 in the viewer, compare, the upload sheet and the measurements sheet.
// States: empty, viewer, compare, the add sheet, the upload sheet with 3 items (one failed, one checking), the menu,
// edit date, the delete confirm, adjust, the camera (running, guides off, moving the lines, review), the measurements log,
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
// The footer's @trainbloom handle used to be DESIGN.md's [Legacy] Comet Violet (3.79:1); since A4 it is Midnight Ink,
// so nothing is excluded: every node is checked.
const KNOWN_GAPS = [];
const list = (a) => (a.length ? " (" + a.join("; ") + ")" : "");

// the two checks every state gets
// Controls whose 48px change waits on a screenshots-first approval. None on this branch: the A3c photo and measurement
// controls and the A11c consent-sheet links are all 48px. An entry here would print a NOTE for each control still
// under 48px (every other control must be 48x48), and an entry no tested control ever measures under 48px is stale and
// fails (end of run), so the list goes when the approved change lands.
const PENDING_48 = [];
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
// an open sheet or the camera is fixed or in the top layer, so it never makes the page scroll: check it on its own.
// It doesn't scroll sideways, and every visible control and text inside it is within the screen (a strip that is meant
// to scroll sideways, such as the thumbnails, is skipped).
const nothingCut = async (p, label) => {
  const r = await p.evaluate(() => {
    const bad = [], boxes = [...document.querySelectorAll("dialog[open], .cam")];
    for (const o of boxes) {
      if (o.scrollWidth > o.clientWidth + 1) bad.push((o.className || o.tagName).toString().split(" ")[0] + " scrolls sideways by " + (o.scrollWidth - o.clientWidth) + "px");
      for (const e of o.querySelectorAll("button, a[href], input, select, label, h2, p, li")) {
        const cs = getComputedStyle(e), q = e.getBoundingClientRect();
        if (!q.width || !q.height || cs.visibility === "hidden" || e.closest(".sr-only, [hidden]")) continue;
        let sc = false; for (let a = e.parentElement; a && a !== o; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if ((ox === "auto" || ox === "scroll") && a.scrollWidth > a.clientWidth) { sc = true; break; } }
        if (sc) continue;
        if (q.left < -0.5 || q.right > innerWidth + 0.5) bad.push((e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 20) + " " + Math.round(q.left) + "-" + Math.round(q.right));
      }
    }
    return { n: boxes.length, bad };
  });
  ok(r.n > 0 && !r.bad.length, label + ": at 320px nothing in it is cut off or scrolls sideways (" + r.n + " open)" + list(r.bad.slice(0, 6)));
};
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

    { // the consent sheet without the health paragraph (health consent current, photo consent missing)
      const db = H.seed(Object.assign({}, PHOTOS, { dbOpts: { consent: false } }));
      db.tables.health_consents.push({ user_id: H.UID, version: H.F.POLICY_VERSION, consented_at: "2026-01-01T00:00:00.000Z" });
      const { ctx, p } = await H.open(b, Object.assign({ db }, PHOTOS, V));
      await p.click('[data-act="add"]'); await sleep(300); await p.click('.pp-sheet [data-act="upload"]'); await sleep(600);
      ok(await p.isVisible("dialog.pp-consent") && !(await p.$("dialog.pp-consent .pp-chealth")), "consent sheet, no health paragraph" + at + ": 'Before your first photo' is open without the health paragraph");
      await check(p, "consent sheet, no health paragraph" + at);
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
      await p.click('[data-a="guides"]'); await sleep(200);           // T3: Guides is an on/off toggle (it opened a menu)
      ok(await p.getAttribute('[data-a="guides"]', "aria-pressed") === "false" && !(await p.$(".cam-guides")), "camera" + at + ": Guides turns the lines off");
      await check(p, "camera guides off" + at);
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
      await check(p, "invite screen" + at, { scope: [".mb-invite"] });
      await btn.click(); await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      ok(await p.isVisible("dialog.mb-sheet[open]"), "invite" + at + ": the delete confirm sheet opens");
      await check(p, "invite delete confirm" + at);   // its Close (.mb-x, 44x44 drawn) is 48x48 through its invisible ::before and ::after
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
    await nothingCut(p, "upload sheet");
    await ctx.close(); }
  { const V = { viewport: { width: 320, height: 568 } };
    const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, V));
    await p.click(".pp-more"); await sleep(300); await p.click('[data-act="m-adjust"]'); await sleep(400);
    await noSideScroll(p, "adjust sheet");
    await nothingCut(p, "adjust sheet");
    await p.keyboard.press("Escape"); await sleep(300);
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]');
    await until(() => p.evaluate(() => { const v = document.querySelector(".cam video"); return !!(v && v.readyState >= 2); }), 8000);
    await noSideScroll(p, "camera");
    await nothingCut(p, "camera");
    await ctx.close(); }
  { const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, { viewport: { width: 320, height: 568 }, dbOpts: { consent: false } }));
    await p.click('[data-act="add"]'); await sleep(300); await p.click('.pp-sheet [data-act="upload"]'); await sleep(600);
    ok(await p.isVisible("dialog.pp-consent"), "consent sheet @320: it is open");
    await noSideScroll(p, "consent sheet");
    await nothingCut(p, "consent sheet");
    await ctx.close(); }
  { const { ctx, p } = await H.open(b, { ms: MS, viewport: { width: 320, height: 568 } });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600);
    await noSideScroll(p, "measurements sheet");
    await nothingCut(p, "measurements sheet");
    await p.click('[data-act="history"]'); await sleep(300); await p.click('[data-act="detail"][data-k="waist"]'); await sleep(300);
    await noSideScroll(p, "measurements sheet, detail");
    await nothingCut(p, "measurements sheet, detail");
    await ctx.close(); }

  // A3c: the 48px change keeps the layout. (1) The footer links' hit area grows, their line doesn't: p.pp-foot is as
  // tall as with plain inline links (measured at runtime with the link rule overridden), and points 1px inside each
  // edge of a 48x48 box (at least the link's width) centred on each link hit that link. (2) A value and its unit in the
  // measurements log never break apart. (3) The camera preview keeps its size at 1280x900 (the 44px controls' layout,
  // measured on ae7b2cb; the T3 labelled controls keep it, except where T3 changed the state itself).
  // the controls whose area (a 4px grid of points over the whole box, 1px in from its edges) any of the given link hit
  // boxes covers: elementFromPoint returns one of those links (not the control itself) somewhere in it
  const coveredBy = (linkSel, ctlSel) => {
    const links = [...document.querySelectorAll(linkSel)], out = [];
    for (const c of document.querySelectorAll(ctlSel)) {
      const q0 = c.getBoundingClientRect(); if (!q0.width || !q0.height) continue;
      c.scrollIntoView({ block: "center" }); const q = c.getBoundingClientRect(); let hit = null;
      for (let y = q.top + 1; y <= q.bottom - 1 && !hit; y += Math.min(4, Math.max(1, q.height - 2))) for (let x = q.left + 1; x <= q.right - 1 && !hit; x += 4) {
        if (y < 0 || y >= innerHeight || x < 0 || x >= innerWidth) continue;
        const e = document.elementFromPoint(x, y), a = links.find((l) => l !== c && (e === l || l.contains(e)));
        if (a && !c.contains(a)) hit = a.textContent.trim() + " at " + Math.round(x) + "," + Math.round(y);
      }
      if (hit) out.push((c.textContent || c.tagName).trim().slice(0, 24) + " (" + hit + ")");
    }
    return out;
  };
  console.log("A3c: layout kept");
  for (const vw of [360, 390, 1280]) {
    const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, { viewport: VIEWS[vw] }));
    const r = await p.evaluate(() => {
      const foot = document.querySelector("p.pp-foot"), links = [...foot.querySelectorAll("a")];
      const now = { h: foot.getBoundingClientRect().height, lh: getComputedStyle(foot).lineHeight };
      const s = document.createElement("style");
      s.textContent = ".pp-foot a { display: inline !important; position: static !important; min-height: 0 !important; white-space: normal !important; } .pp-foot a::before { content: none !important; }";
      document.head.appendChild(s);
      const plain = { h: foot.getBoundingClientRect().height, lh: getComputedStyle(foot).lineHeight };
      s.remove();
      const hits = links.map((a) => {
        a.scrollIntoView({ block: "center" });
        const rc = a.getBoundingClientRect(), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2, w = Math.max(48, rc.width);
        const box = { l: cx - w / 2, r: cx + w / 2, t: cy - 24, b: cy + 24 };
        const miss = [["left", box.l + 1, cy], ["right", box.r - 1, cy], ["top", cx, box.t + 1], ["bottom", cx, box.b - 1]].filter(([, x, y]) => { const e = document.elementFromPoint(x, y); return !(e && (e === a || a.contains(e))); }).map((x) => x[0]);
        return a.textContent + (miss.length ? " misses " + miss.join("/") : "");
      });
      return { now, plain, hits };
    });
    ok(Math.abs(r.now.h - r.plain.h) < 0.5 && r.now.lh === r.plain.lh, "A3c footer @" + vw + ": p.pp-foot keeps its height and line height with 48px link targets (" + r.now.h.toFixed(1) + "px / " + r.now.lh + "; plain links " + r.plain.h.toFixed(1) + "px / " + r.plain.lh + ")");
    ok(r.hits.length === 2 && r.hits.every((x) => !/misses/.test(x)), "A3c footer @" + vw + ": each link takes taps 1px inside every edge of a 48x48 box around it (" + r.hits.join("; ") + ")");
    const cov = await p.evaluate(coveredBy, ["p.pp-foot a", "#photos button, #photos a[href], #photos input, #photos label, .site-footer a[href]"]);
    ok(!cov.length, "A3c footer @" + vw + ": no footer link's 48px box covers a neighbouring control (the other link included)" + list(cov));
    await ctx.close();
  }
  // 320x568 with WCAG 1.4.12 text spacing, and with the footer at 125%: the links wrap instead of running off screen
  for (const [label, css] of [["WCAG 1.4.12 text spacing", "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }"], ["the footer at 125%", "p.pp-foot { font-size: 125% !important; }"]]) {
    const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, { viewport: { width: 320, height: 568 } }));
    await p.addStyleTag({ content: css }); await sleep(200);
    const r = await p.evaluate(() => {
      const foot = document.querySelector("p.pp-foot"), fr = foot.getBoundingClientRect();
      const bad = [...foot.querySelectorAll("a")].map((a) => { const q = a.getBoundingClientRect(); return { t: a.textContent, l: q.left, r: q.right, frags: a.getClientRects().length }; })
        .filter((x) => x.l < 0 || x.r > innerWidth || x.l < fr.left - 0.5 || x.r > fr.right + 0.5 || x.frags !== 1).map((x) => x.t + " " + Math.round(x.l) + "-" + Math.round(x.r));
      return { bad, w: innerWidth, sw: document.documentElement.scrollWidth };
    });
    ok(!r.bad.length && r.sw <= r.w, "A3c footer @320 with " + label + ": every link is whole and inside the screen and the paragraph, nothing clipped (scrollWidth " + r.sw + ")" + list(r.bad));
    await ctx.close();
  }
  for (const vw of [360, 390]) {
    const { ctx, p } = await H.open(b, { ms: MS, viewport: VIEWS[vw] });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600);
    const r = await p.evaluate(() => [...document.querySelectorAll("dialog[open] .ms-last")].map((e) => {
      const n = e.firstChild, t = n ? n.textContent : "", m = /(\d+(?:\.\d+)?)(\s)(in|cm)\b/.exec(t);
      if (!m) return { t, skip: true };
      const at = (i, j) => { const g = document.createRange(); g.setStart(n, i); g.setEnd(n, j); return g.getClientRects()[0].top; };
      const v = at(m.index, m.index + m[1].length), u = at(m.index + m[1].length + 1, m.index + m[0].length);
      return { t, same: Math.abs(v - u) < 1 };
    }));
    const vals = r.filter((x) => !x.skip);
    ok(vals.length > 0 && vals.every((x) => x.same), "A3c measurements log @" + vw + ": each value and its unit sit on one line (" + vals.map((x) => JSON.stringify(x.t) + (x.same ? "" : " BREAKS")).join("; ") + ")");
    await ctx.close();
  }
  { const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, { viewport: VIEWS[1280] }));
    const box = () => p.evaluate(() => { const r = document.querySelector(".cam-stage").getBoundingClientRect(); return { w: r.width, h: r.height }; });
    const same = (got, w, h, label) => ok(Math.abs(got.w - w) < 0.5 && Math.abs(got.h - h) < 0.5, "A3c camera @1280: the preview keeps its size, " + label + " (" + got.w.toFixed(1) + "x" + got.h.toFixed(1) + ", on ae7b2cb " + w + "x" + h + ")");
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]');
    await until(() => p.evaluate(() => { const v = document.querySelector(".cam video"); return !!(v && v.readyState >= 2); }), 8000);
    same(await box(), 540, 720, "running");
    // T3: the guides menu is gone (Guides is an on/off toggle) and moving the lines puts Up and Down below the preview
    // instead of a line of text, so those two states are measured on the T3 layout; the others keep ae7b2cb's sizes
    await p.click('[data-a="guides"]'); await sleep(200);
    same(await box(), 540, 720, "guides off (T3; was the guides menu, 499.5x666)");
    await p.click('[data-a="g-move"]'); await sleep(300);
    same(await box(), 503.25, 671, "moving the lines (T3; was 498x664)");
    await p.click('[data-a="g-done"]'); await sleep(200);
    while (!/Timer off/.test(await H.text(p, '[data-a="timer"]'))) await p.click('[data-a="timer"]');
    await p.click('[data-a="shutter"]'); await until(() => p.isVisible(".cam-shot"), 5000);
    same(await box(), 574.5, 766, "review");
    await p.click('[data-a="use"]'); await sleep(500);
    same(await box(), 435, 580, "with a kept photo");
    await ctx.close(); }

  // A11c: the consent sheet's links get 48px hit areas without changing their lines. Each note with a link is as tall,
  // with the same line height, as with plain inline links (measured at runtime with the link rule overridden); points
  // 1px inside each edge of a 48x48 box (at least the link's width) centred on each link hit that link.
  console.log("A11c: consent sheet links");
  for (const vw of [360, 390, 1280]) {
    const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, { viewport: VIEWS[vw] }, { dbOpts: { consent: false } }));
    await p.click('[data-act="add"]'); await sleep(300); await p.click('.pp-sheet [data-act="upload"]'); await sleep(600);
    const r = await p.evaluate(() => {
      const notes = [...document.querySelectorAll("dialog.pp-consent .ms-note")].filter((n) => n.querySelector("a"));
      const size = () => notes.map((n) => ({ h: n.getBoundingClientRect().height, lh: getComputedStyle(n).lineHeight }));
      const now = size(), s = document.createElement("style");
      s.textContent = ".pp-consent .ms-note a { display: inline !important; position: static !important; min-height: 0 !important; white-space: normal !important; } .pp-consent .ms-note a::before { content: none !important; }";
      document.head.appendChild(s); const plain = size(); s.remove();
      const hits = notes.map((n) => n.querySelector("a")).map((a) => {
        a.scrollIntoView({ block: "center" });
        const rc = a.getBoundingClientRect(), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2, w = Math.max(48, rc.width);
        const box = { l: cx - w / 2, r: cx + w / 2, t: cy - 24, b: cy + 24 };
        const miss = [["left", box.l + 1, cy], ["right", box.r - 1, cy], ["top", cx, box.t + 1], ["bottom", cx, box.b - 1]].filter(([, x, y]) => { const e = document.elementFromPoint(x, y); return !(e && (e === a || a.contains(e))); }).map((x) => x[0]);
        return a.textContent + (miss.length ? " misses " + miss.join("/") : "");
      });
      // and no link's box covers another control, with 2px to spare: each link's ::before box (from its computed
      // left, right, top, height and margin-top) is at least 2px clear of every button's and label's box, and no point
      // of a 2px grid over each of those controls' whole area hits a link
      const links = notes.map((n) => n.querySelector("a")), covered = [];
      for (const c of document.querySelectorAll("dialog.pp-consent button, dialog.pp-consent label")) {
        c.scrollIntoView({ block: "center" }); const q = c.getBoundingClientRect(); let why = "";
        for (const a of links) {
          const r = a.getBoundingClientRect(), cs = getComputedStyle(a, "::before");
          const L = r.left + parseFloat(cs.left), R = r.right - parseFloat(cs.right), T = r.top + parseFloat(cs.top) + parseFloat(cs.marginTop), B = T + parseFloat(cs.height);
          const gap = Math.max(q.left - R, L - q.right, q.top - B, T - q.bottom);
          if (gap < 2) { why = a.textContent + "'s box is " + gap.toFixed(1) + "px from it"; break; }
        }
        for (let y = q.top + 0.5; y < q.bottom && !why; y += 2) for (let x = q.left + 0.5; x < q.right && !why; x += 2) {
          const e = document.elementFromPoint(x, y); if (links.some((a) => e === a || a.contains(e))) why = "a link takes " + Math.round(x) + "," + Math.round(y);
        }
        if (why) covered.push((c.textContent || "").trim().slice(0, 20) + " (" + why + ")");
      }
      return { now, plain, hits, covered };
    });
    const f = (a) => a.map((x) => x.h.toFixed(1) + "px/" + x.lh).join(", ");
    ok(r.now.length === 2 && r.now.every((x, i) => Math.abs(x.h - r.plain[i].h) < 0.5 && x.lh === r.plain[i].lh), "A11c consent sheet @" + vw + ": each note with a link keeps its height and line height with 48px link targets (" + f(r.now) + "; plain links " + f(r.plain) + ")");
    ok(r.hits.length === 2 && r.hits.every((x) => !/misses/.test(x)), "A11c consent sheet @" + vw + ": each link takes taps 1px inside every edge of a 48x48 box around it (" + r.hits.join("; ") + ")");
    ok(!r.covered.length, "A11c consent sheet @" + vw + ": no link's 48px box covers the checkbox or a button, with at least 2px clear" + list(r.covered));
    await ctx.close();
  }

  // A19, the Save-only bar (Tony's choice). Both sheets have the same bar: a hairline over the sheet's width, 12px, Save
  // (with its error or status line when there is one), then the sheet's bottom edge. Upload sheet (3 photos): Save is
  // fully in view without scrolling. Measurements log: (1) the bar holds only Save; (2) History, Choose measurements,
  // How to measure and the privacy note are in the scrolling area, not in the bar; (3) Tab from the last field reaches
  // its help, then Save, then History; (4) the bar is at least 48px tall and Save a 48x48 target, and the bar sits where
  // the upload sheet's does; (5) at every scroll position each row control whose centre is above the bar takes taps
  // (the bar is the bottom of the visible area) and axe's target-size rule finds nothing; (6) at the end of the scroll
  // nothing in the sheet is under the bar; (7) with the keyboard open (390x500) Save stays in view and takes taps
  // wherever the sheet is scrolled, and no control reached with Tab is left under the bar (WCAG 2.4.11).
  console.log("A19: the Save-only bar");
  const saveInView = (s) => { const e = document.querySelector(s), d = e && e.closest("dialog[open]"); if (!d) return { ok: false, why: "no Save in an open sheet" };
    const r = e.getBoundingClientRect(), dr = d.getBoundingClientRect(), cs = getComputedStyle(d);
    const vis = { t: dr.top + parseFloat(cs.borderTopWidth), b: dr.bottom - parseFloat(cs.borderBottomWidth) };
    let clip = null; for (let a = e.parentElement; a && a !== d; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if (o === "auto" || o === "scroll" || o === "hidden") clip = a; }
    const cr = clip && clip.getBoundingClientRect();
    const inVp = r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, inDlg = r.top >= vis.t && r.bottom <= vis.b;
    const inClip = !cr || (r.top >= cr.top && r.bottom <= cr.bottom);
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: inVp && inDlg && inClip && (top === e || e.contains(top)), why: "Save " + r.top.toFixed(0) + "-" + r.bottom.toFixed(0) + ", sheet " + vis.t.toFixed(0) + "-" + vis.b.toFixed(0) + ", viewport 0-" + innerHeight + (inClip ? "" : ", clipped by a scrolling area") }; };
  // the bar of the open sheet: where it sits (from the sheet's inner bottom edge), its height, and Save's box
  const barGeom = () => { const d = document.querySelector("dialog[open]"), bar = d && d.querySelector(".ms-bar"); if (!bar) return null;
    const s = bar.querySelector("button"), br = bar.getBoundingClientRect(), sr = s.getBoundingClientRect(), dr = d.getBoundingClientRect(), bw = parseFloat(getComputedStyle(d).borderBottomWidth);
    return { lineUp: Math.round(dr.bottom - bw - br.top), saveUp: Math.round(dr.bottom - bw - sr.bottom), h: Math.round(br.height), sw: Math.round(sr.width), sh: Math.round(sr.height), left: Math.round(br.left - dr.left), right: Math.round(dr.right - br.right) }; };
  const scroller = (el) => { for (let a = el.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if ((o === "auto" || o === "scroll") && a.scrollHeight > a.clientHeight + 1) return a; } return null; };
  const openLog = async (V) => { const o = await H.open(b, Object.assign({ ms: MS }, V));
    await o.p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await o.p.goto(H.BASE + "/profile/?open=measurements"); await sleep(2600); return o; };
  for (const vw of [390, 360]) {
    const V = { viewport: VIEWS[vw] }, at = " @" + vw + "x" + VIEWS[vw].height;
    let upBar = null;
    { const { ctx, p } = await H.open(b, Object.assign({}, PHOTOS, V));
      await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(200);
      await p.setInputFiles("input[data-files]", [file("fig0.jpg"), file("fig1.jpg"), file("fig2.jpg")]);
      await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length === 3 && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
      await sleep(300);
      const r = await p.evaluate(saveInView, '[data-act="up-save"]');
      ok(r.ok, "A19 upload sheet, 3 photos" + at + ": Save is fully in view inside the sheet without scrolling (" + r.why + ")");
      upBar = await p.evaluate(barGeom);
      await ctx.close(); }
    { const { ctx, p } = await openLog(V);
      const r0 = await p.evaluate(saveInView, ".ms-save");
      ok(r0.ok, "A19 measurements log" + at + ": Save is fully in view inside the sheet (" + r0.why + ")");
      // (1) and (2)
      const parts = await p.evaluate((scrollerSrc) => {
        const scroller = eval(scrollerSrc), d = document.querySelector("dialog[open]"), bar = d.querySelector(".ms-bar");
        const inBar = [...bar.querySelectorAll("*")].filter((e) => e.matches("button, a[href], input, select, textarea, [tabindex], p, ul, div")).map((e) => e.tagName + "." + e.className);
        const rowsSc = scroller(d.querySelector(".ms-rows"));
        const moved = [['[data-act="history"]', "History"], ['[data-act="choose"]', "Choose measurements"], ['.ms-foot [data-act="tips"]', "How to measure"], [".ms-private", "privacy note"]].map(([sel, name]) => {
          const e = d.querySelector(sel); if (!e) return name + " missing";
          if (bar.contains(e)) return name + " is in the bar";
          if (!rowsSc || scroller(e) !== rowsSc) return name + " is not in the rows' scrolling area";
          return "";
        });
        return { inBar, text: bar.textContent.trim(), moved, rowsSc: rowsSc ? rowsSc.tagName + "." + rowsSc.className : "none" };
      }, scroller.toString());
      ok(parts.inBar.length === 1 && /ms-save/.test(parts.inBar[0]) && parts.text === "Save measurements", "A19 measurements log" + at + ": the bar holds only Save (" + (parts.inBar.join(", ") || "nothing") + "; text " + JSON.stringify(parts.text) + ")");
      ok(parts.moved.every((x) => !x), "A19 measurements log" + at + ": History, Choose measurements, How to measure and the privacy note are in the scrolling area (" + parts.rowsSc + "), not the bar" + list(parts.moved.filter(Boolean)));
      // (4)
      const g = await p.evaluate(barGeom);
      ok(g && g.h >= 48 && g.sw >= 48 && g.sh >= 48, "A19 measurements log" + at + ": the bar is at least 48px tall and Save is a 48x48 target (bar " + (g && g.h) + "px, Save " + (g && g.sw + "x" + g.sh) + ")");
      ok(g && upBar && g.lineUp === upBar.lineUp && g.saveUp === upBar.saveUp && g.sw === upBar.sw && g.sh === upBar.sh && g.left === upBar.left && g.right === upBar.right,
        "A19 measurements log" + at + ": the bar matches the upload sheet's (log " + JSON.stringify(g) + ", upload " + JSON.stringify(upBar) + ")");
      // (5)
      const hidden = [], axeHits = [], seen = new Set();
      for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1, 0.5, 0.1]) {
        const r = await p.evaluate(([f, scrollerSrc]) => {
          const scroller = eval(scrollerSrc), rows = document.querySelector("dialog[open] .ms-rows"), sc = scroller(rows);
          if (!sc) return { pos: "nothing scrolls", hid: [], ids: [] };
          sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * f);
          const cr = sc.getBoundingClientRect(), barTop = document.querySelector("dialog[open] .ms-bar").getBoundingClientRect().top, hid = [], ids = [];
          for (const c of rows.querySelectorAll("input, button")) {
            const q = c.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
            if (y < Math.max(cr.top, 0) || y >= Math.min(barTop, innerHeight)) continue;          // scrolled out of view (the bar is the bottom of it)
            ids.push(c.id || c.dataset.k);
            const e = document.elementFromPoint(x, y);
            if (!(e === c || c.contains(e))) hid.push((c.id || c.getAttribute("aria-label")) + " under " + (e ? (e.className || e.tagName) : "nothing"));
          }
          return { pos: sc.className + " " + sc.scrollTop, hid, ids };
        }, [f, scroller.toString()]);
        await sleep(50);
        r.ids.forEach((x) => seen.add(x)); hidden.push(...r.hid.map((x) => x + " at " + r.pos));
        const v = await H.axe(p, { include: [["html"]], exclude: KNOWN_GAPS.map((x) => [x]) });
        axeHits.push(...v.filter((x) => /^target-size/.test(x)).map((x) => x + " at " + r.pos));
      }
      ok(!hidden.length && seen.size >= 6, "A19 measurements log" + at + ": every row control above the bar takes taps at every scroll position (" + seen.size + " controls checked" + list(hidden) + ")");
      ok(!axeHits.length, "A19 measurements log" + at + ": axe target-size finds nothing at any scroll position" + list(axeHits));
      // (6)
      const end = await p.evaluate(() => {
        const d = document.querySelector("dialog[open]"), bar = d.querySelector(".ms-bar"); d.scrollTop = d.scrollHeight;
        const br = bar.getBoundingClientRect(), out = [];
        for (const e of d.querySelectorAll("button, input, a[href], select, .ms-foot, .ms-private, .ms-row")) {
          if (bar.contains(e)) continue;
          const q = e.getBoundingClientRect(); if (!q.height) continue;
          if (q.bottom > br.top + 0.5 && q.top < br.bottom - 0.5) out.push((e.getAttribute("aria-label") || e.textContent || e.className).trim().slice(0, 24));
          else if (q.top >= br.bottom) { const h = document.elementFromPoint(q.left + q.width / 2, q.top + Math.min(q.height, 20) / 2); if (!(h === e || e.contains(h))) out.push((e.textContent || e.className).trim().slice(0, 24) + " covered"); }
        }
        return { out, at: d.scrollTop, under: [...d.querySelectorAll(".ms-foot, .ms-private")].every((e) => e.getBoundingClientRect().top >= br.bottom) };
      });
      ok(!end.out.length && end.under, "A19 measurements log" + at + ": at the end of the scroll (" + end.at + ") nothing is under the bar, and the links and note sit below it" + list(end.out));
      // (3)
      await p.evaluate(() => { document.querySelector("dialog[open]").scrollTop = 0; });
      await p.focus(".ms-row:last-child input"); const order = [];
      for (let i = 0; i < 3; i++) { await p.keyboard.press("Tab"); order.push(await p.evaluate(() => { const e = document.activeElement; return e.classList.contains("ms-save") ? "Save" : (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 30); })); }
      ok(/^How to measure /.test(order[0]) && order[1] === "Save" && order[2] === "History", "A19 measurements log" + at + ": Tab from the last field goes to its help, then Save, then History (" + order.join(" > ") + ")");
      // a re-render (opening a field's help) keeps the scrolling area where it was
      const kept = await p.evaluate(async (scrollerSrc) => {
        const scroller = eval(scrollerSrc), rows = document.querySelector("dialog[open] .ms-rows"), sc = scroller(rows);
        sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) / 2); const before = sc.scrollTop;
        const cr = sc.getBoundingClientRect(), barTop = document.querySelector("dialog[open] .ms-bar").getBoundingClientRect().top;
        const q = [...rows.querySelectorAll('[data-act="help"]')].find((b) => { const r = b.getBoundingClientRect(); return r.top > cr.top && r.bottom < barTop && b.getAttribute("aria-expanded") === "false"; });
        q.click(); await new Promise((r) => setTimeout(r, 150));
        return { before, after: scroller(document.querySelector("dialog[open] .ms-rows")).scrollTop, opened: !!document.querySelector("dialog[open] .ms-help") };
      }, scroller.toString());
      ok(kept.opened && Math.abs(kept.after - kept.before) <= 1, "A19 measurements log" + at + ": opening a field's help re-renders the sheet and keeps the scroll position (" + kept.before + " -> " + kept.after + ")");
      await ctx.close(); }
  }
  // (7) the keyboard open: a 390x500 viewport (what is left above an on-screen keyboard)
  { const at = " @390x500 (keyboard open)", { ctx, p } = await openLog({ viewport: { width: 390, height: 500 } });
    const bad = [];
    for (const f of [0, 0.5, 1]) {
      await p.evaluate((f) => { const d = document.querySelector("dialog[open]"); d.scrollTop = Math.round((d.scrollHeight - d.clientHeight) * f); }, f);
      const r = await p.evaluate(saveInView, ".ms-save"); if (!r.ok) bad.push("scrolled " + f + ": " + r.why);
    }
    ok(!bad.length, "A19 measurements log" + at + ": Save is in view and takes taps wherever the sheet is scrolled" + list(bad));
    await p.evaluate(() => { document.querySelector("dialog[open]").scrollTop = 0; });
    await p.focus("#ms-date"); const under = [], visited = [];
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press("Tab"); await sleep(30);
      const r = await p.evaluate(() => { const e = document.activeElement, d = document.querySelector("dialog[open]"), bar = d.querySelector(".ms-bar");
        const name = e.classList.contains("ms-save") ? "Save" : (e.id || e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 24);
        if (bar.contains(e)) return { name, ok: true };
        const q = e.getBoundingClientRect(), br = bar.getBoundingClientRect(), h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        return { name, ok: (q.bottom <= br.top + 0.5 || q.top >= br.bottom - 0.5) && q.top >= 0 && q.bottom <= innerHeight && (h === e || e.contains(h)) }; });
      visited.push(r.name); if (!r.ok) under.push(r.name);
      if (r.name === "History") break;
    }
    ok(visited.includes("Save") && visited.includes("History") && !under.length, "A19 measurements log" + at + ": Tab reaches every field, Save and History, and none is left under the bar or off screen (" + visited.length + " stops" + list(under) + ")");
    await ctx.close(); }

  await b.close();
  // stale entries: every PENDING_48 selector must still match a control that measures under 48px somewhere
  const stale = PENDING_48.filter((x) => !(pendingSeen.get(x.sel) || {}).under).map((x) => x.tag + " " + x.sel + (pendingSeen.has(x.sel) ? " (all " + pendingSeen.get(x.sel).total + " at 48px or more)" : " (never seen)"));
  ok(!stale.length, "PENDING_48 has no stale entry: each still matches a control under 48px" + list(stale));
  t.done();
})().catch((e) => { console.error(e); process.exit(1); });
