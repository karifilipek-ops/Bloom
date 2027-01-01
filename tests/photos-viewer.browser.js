// The photo viewer and Compare (F6, with F4's link refresh and F11's Position buttons): focus after every action and
// never stolen by async work, the live region, alt text, lazy thumbnails, private links renewed in place and retried
// once, the full-photo Retry, Compare's date swap, the measurement line, and moving a photo without dragging.
//   BASE=http://localhost:8765 node tests/photos-viewer.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;

const SESS = [[60, "s1"], [30, "s2"], [2, "s3"]];
const PHOTOS = [["s1", "front", "fig0.jpg"], ["s1", "side", "fig1.jpg"], ["s2", "front", "fig1.jpg"], ["s2", "side", "fig2.jpg"], ["s3", "front", "fig2.jpg"], ["s3", "side", "fig0.jpg"]];
const PAGE = { path: "/progress-photos/", sessions: SESS, photos: PHOTOS, wait: 2600 };
const active = (p) => p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, act: a.getAttribute("data-act"), v: a.getAttribute("data-v"), pressed: a.getAttribute("aria-pressed"), text: (a.textContent || "").trim(), label: a.getAttribute("aria-label"), scrub: a.hasAttribute("data-scrub"), inDialog: !!a.closest("dialog[open]") }; });
const live = async (p) => { await sleep(120); return H.text(p, "#pp-live"); };
async function tabTo(p, test, max = 40, shift = false) {
  for (let i = 0; i < max; i++) { await p.keyboard.press(shift ? "Shift+Tab" : "Tab"); if (await p.evaluate(test)) return true; }
  return false;
}
const token = (src) => { const m = /[?&]token=(\d+)/.exec(src || ""); return m ? +m[1] : 0; };
// every link the page asks for: its lifetime (expiresIn, seconds) from each sign request's body, batch or single
const signTTLs = (ctx) => { const out = []; ctx.on("request", (r) => { if (r.method() === "POST" && /\/storage\/v1\/object\/sign\//.test(r.url())) { try { out.push(JSON.parse(r.postData() || "{}").expiresIn); } catch (e) { out.push(null); } } }); return out; };
const signBodies = (ctx) => { const out = []; ctx.on("request", (r) => { if (r.method() === "POST" && /\/storage\/v1\/object\/sign\/progress-photos$/.test(r.url().split("?")[0])) { try { out.push(JSON.parse(r.postData() || "{}").paths || []); } catch (e) { out.push([]); } } }); return out; };

(async () => {
  const b = await chromium.launch();

  // ---------- keyboard walk, live region, alt text, thumbnails ----------
  {
    const { ctx, p, errors } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    ok((await active(p)).tag === "BODY", "viewer: after the first load focus is on nothing (BODY), never pulled onto the page");
    ok(await p.evaluate(() => !document.getElementById("photos").hasAttribute("aria-live")), "viewer: #photos is not a live region (no aria-live attribute)");
    ok(await p.evaluate(() => { const l = document.getElementById("pp-live"); return !!l && l.getAttribute("aria-live") === "polite" && l.classList.contains("sr-only") && l.parentNode === document.getElementById("photos").parentNode && !document.getElementById("photos").contains(l); }), "viewer: #pp-live (sr-only, aria-live polite) sits beside #photos, outside it");
    const alt = await p.getAttribute(".pp-viewer .pp-frame .pp-img", "alt");
    ok(/^Front photo, [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(alt || ""), "viewer: the main photo's alt names the angle and the full date [" + alt + "]");
    const th = await p.$$eval(".pp-thumbs img", (l) => l.map((i) => ({ lazy: i.getAttribute("loading"), dec: i.getAttribute("decoding"), w: i.getAttribute("width"), h: i.getAttribute("height"), path: i.getAttribute("data-path"), alt: i.getAttribute("alt") })));
    ok(th.length === 3 && th.every((x) => x.lazy === "lazy" && x.dec === "async" && x.w === "60" && x.h === "80" && /_t\.jpg$/.test(x.path || "") && x.alt === ""), "viewer: every timeline thumbnail is loading=lazy decoding=async 60x80 with data-path and alt=\"\"");
    ok(await p.$$eval("#photos img", (l) => l.length > 0 && l.every((i) => i.hasAttribute("data-path"))), "viewer: every image the page renders carries data-path (so its link can be renewed)");

    const onSide = await tabTo(p, () => { const a = document.activeElement; return a.dataset.act === "angle" && a.dataset.v === "side"; });
    await p.keyboard.press("Enter"); await sleep(150);
    let a = await active(p);
    ok(onSide && a.act === "angle" && a.v === "side" && a.pressed === "true", "keyboard walk: Enter on 'Side' keeps focus on the Side button, now aria-pressed=true");
    ok(/^Side photo, [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(await live(p)), "live: an angle change announces 'Side photo, <date>'");
    const onCmp = await tabTo(p, () => document.activeElement.dataset.act === "compare");
    await p.keyboard.press("Enter"); await sleep(150);
    a = await active(p);
    ok(onCmp && a.tag === "H1" && a.text === "Compare", "keyboard walk: Enter on Compare moves focus to the Compare view's h1");
    ok(/^Comparing [A-Z][a-z]{2} \d{1,2}(, \d{4})? and [A-Z][a-z]{2} \d{1,2}(, \d{4})?, side$/.test(await live(p)), "live: entering compare announces 'Comparing <date> and <date>, side'");
    const alts = await p.$$eval(".pp-wipe .pp-img", (l) => l.map((i) => i.alt));
    ok(alts.length === 2 && alts.some((x) => /^Earlier: side photo, [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(x)) && alts.some((x) => /^Later: side photo, [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(x)), "compare: the two layers' alts start 'Earlier:' and 'Later:' with the angle and date " + JSON.stringify(alts));
    await p.keyboard.press("Shift+Tab"); a = await active(p);
    const onBack = a.act === "view";
    await p.keyboard.press("Enter"); await sleep(150);
    a = await active(p);
    ok(onBack && a.act === "compare", "keyboard walk: Back (from compare) returns focus to the Compare button");
    const onRange = await tabTo(p, () => document.activeElement.hasAttribute("data-scrub"), 40, true);
    const before = await p.getAttribute(".pp-viewer .pp-frame .pp-img", "alt");
    await p.keyboard.press("ArrowLeft"); await sleep(120); await p.keyboard.press("ArrowLeft"); await sleep(150);
    a = await active(p);
    const after = await p.getAttribute(".pp-viewer .pp-frame .pp-img", "alt");
    ok(onRange && a.scrub && after !== before && /^Side photo, /.test(after || ""), "keyboard walk: arrow keys on the scrubber change the date and keep focus on the range [" + before + " -> " + after + "]");
    await sleep(400);
    ok(/^Side photo, /.test(await live(p)), "live: scrubbing announces the date once it settles (debounced)");
    const pressed = await p.$$eval('.pp-th[aria-pressed="true"]', (l) => l.map((x) => x.dataset.id));
    ok(pressed.length === 1 && pressed[0] === "s1", "scrubber: exactly one thumbnail is pressed, the scrubbed date's");
    ok(!errors.length, "viewer: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- every action in the viewer, its menu and Compare: focus on the control or the fallback, never BODY ----------
  {
    const { ctx, p, errors } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    const lost = [];
    // press key on sel, then check where focus is: want(a) for the expected place; BODY is always a failure
    const step = async (name, sel, key, want) => {
      await p.focus(sel); await p.keyboard.press(key || "Enter"); await sleep(350);
      const a = await active(p);
      if (a.tag === "BODY" || !want(a)) lost.push(name + " -> " + a.tag + " " + (a.act || "") + " " + (a.v || "") + " " + a.text.slice(0, 24));
      return a;
    };
    await step("thumbnail Enter", '.pp-th[data-id="s1"]', "Enter", (a) => a.act === "pick" && a.pressed === "true");
    await step("thumbnail Space", '.pp-th[data-id="s2"]', "Space", (a) => a.act === "pick" && a.pressed === "true");
    await step("angle Side", '[data-act="angle"][data-v="side"]', "Enter", (a) => a.act === "angle" && a.v === "side");
    await step("menu opens", ".pp-more", "Enter", (a) => a.inDialog);
    await p.keyboard.press("Escape"); await sleep(300);
    let a = await active(p); if (a.act !== "menu") lost.push("menu Escape -> " + a.tag + " " + (a.act || ""));
    for (const [m, title] of [["m-date", "Edit date"], ["m-del-photo", "Delete this photo?"], ["m-del-session", "Delete these photos?"]]) {
      await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
      await step("menu > " + m, '[data-act="' + m + '"]', "Enter", (x) => x.inDialog && x.tag === "H2" && x.text === title);
      await p.keyboard.press("Escape"); await sleep(300);
      a = await active(p); if (a.act !== "menu") lost.push(m + " Escape -> " + a.tag + " " + (a.act || ""));
    }
    await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
    await step("menu > Replace", '[data-act="m-replace"]', "Enter", (x) => x.inDialog && x.tag === "BUTTON");
    await p.keyboard.press("Escape"); await sleep(300);
    await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
    await step("menu > Adjust", '[data-act="m-adjust"]', "Enter", (x) => x.inDialog);
    await step("Adjust > Save", '[data-act="adj-save"]', "Enter", (x) => x.act === "menu");
    await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
    await step("menu > Adjust", '[data-act="m-adjust"]', "Enter", (x) => x.inDialog);
    await step("Adjust > Close", '.pp-sheet [data-act="sclose"]', "Enter", (x) => x.act === "menu");
    await step("Compare", '[data-act="compare"]', "Enter", (x) => x.tag === "H1" && x.text === "Compare");
    await step("compare angle", '[data-act="cangle"][data-v="front"]', "Enter", (x) => x.act === "cangle" && x.v === "front" && x.pressed === "true");
    await step("compare slot", '[data-act="cslot"][data-v="a"]', "Enter", (x) => x.act === "cslot" && x.v === "a" && x.pressed === "true");
    await step("compare pick", '.pp-th[data-id="s2"]', "Enter", (x) => x.act === "cpick" && x.pressed === "true");
    await step("compare pick (swap)", '.pp-th[data-id="s3"]', "Enter", (x) => x.act === "cpick" && x.pressed === "true");
    await step("divider", ".pp-div", "ArrowLeft", (x) => x.label && /^Divider between /.test(x.label));
    await step("divider End", ".pp-div", "End", (x) => x.label && /^Divider between /.test(x.label));
    await step("compare scrubber", "[data-scrub]", "ArrowLeft", (x) => x.scrub);
    await step("Back", '[data-act="view"]', "Enter", (x) => x.act === "compare");
    ok(!lost.length, "keyboard walk: every action in the viewer, its menu sheets and Compare leaves focus on its control or the defined fallback, never BODY " + JSON.stringify(lost));
    await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
    await step("menu > Edit date", '[data-act="m-date"]', "Enter", (x) => x.tag === "H2");
    await p.fill('input[name="pp-date"]', H.iso(5)); await p.dispatchEvent('input[name="pp-date"]', "change");
    a = await step("Save date", '[data-act="date-save"]', "Enter", (x) => x.act === "menu");
    const toast1 = await p.evaluate(() => { const t = document.querySelector(".bm-toast"); return t && t.getAttribute("role") + " " + t.textContent; });
    ok(a.act === "menu" && toast1 === "status Date changed.", "keyboard walk: Save date closes the sheet with focus on the photo's menu button, and a status says 'Date changed.' [" + toast1 + "]");
    await step("menu", ".pp-more", "Enter", (x) => x.inDialog);
    await step("menu > Delete photo", '[data-act="m-del-photo"]', "Enter", (x) => x.tag === "H2");
    a = await step("Delete", '[data-act="del-yes"]', "Enter", (x) => x.act === "menu");
    const toast2 = await p.evaluate(() => { const t = document.querySelector(".bm-toast"); return t && t.getAttribute("role") + " " + t.textContent; });
    ok(a.act === "menu" && toast2 === "status Deleted.", "keyboard walk: Delete closes the sheet with focus on the photo's menu button, and a status says 'Deleted.' [" + toast2 + "]");
    ok(!lost.length, "keyboard walk: Save date and Delete never drop focus to BODY " + JSON.stringify(lost));
    ok(!errors.length, "keyboard walk: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- the upload sheet's question: announced from its message, not the box with its buttons ----------
  {
    const { ctx, p, errors } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="upload"]'); await sleep(250);
    await p.setInputFiles("input[data-files]", [H.FIX + "/fig0.jpg"]);
    await p.waitForFunction(() => document.querySelector(".pp-ui") && !document.querySelector(".pp-ui.reading"), null, { timeout: 8000 }).catch(() => {});
    await p.click('.pp-sheet [data-act="sclose"]'); await sleep(250);
    const asked = await p.$(".pp-sheet .ms-ask");
    const alertP = await p.evaluate(() => { const e = document.querySelector(".pp-sheet .ms-ask [role=alert]"); return e ? e.tagName + " " + e.textContent : ""; });
    ok(!!asked && alertP === "P Close without saving these photos?", "live: the upload sheet's question is announced from its message alone (role=alert on the <p>, not the box with its buttons) [" + alertP + "]");
    ok(!errors.length, "live: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- focus safety and the 8-minute link refresh (page clock) ----------
  {
    let bodies = null, ttls = null;
    const { ctx, p, errors } = await H.open(b, Object.assign({ desktop: true, before: async (c) => { bodies = signBodies(c); ttls = signTTLs(c); await c.clock.install(); } }, PAGE));
    await sleep(400);
    const first = await p.$$eval("#photos img[data-path]", (l) => l.map((i) => i.getAttribute("src")));
    const t0 = Math.max(...first.map(token));
    ok(first.length === 4 && first.every((s) => token(s) > 0), "refresh: every image on screen (photo and 3 thumbnails) shows a signed link after load");
    ok((await active(p)).tag === "BODY", "focus safety: nothing is focused after the load (BODY)");
    await p.focus('[data-act="angle"][data-v="side"]');
    await p.evaluate(() => { document.activeElement.id = "was-focused"; });
    await p.clock.fastForward("08:30"); await sleep(800);
    const mid = await p.$$eval("#photos img[data-path]", (l) => l.map((i) => i.getAttribute("src")));
    ok(mid.every((s) => token(s) > t0), "refresh: after 8 minutes every image's link was renewed in place (newer tokens)");
    ok(await p.evaluate(() => document.activeElement.id === "was-focused" && document.activeElement.isConnected), "refresh: the in-place refresh doesn't move focus (the same Side button keeps it)");
    await p.click(".pp-more"); await sleep(300);
    const inMenu = await active(p);
    await p.clock.fastForward("02:30"); await sleep(600);
    await p.evaluate(() => document.dispatchEvent(new Event("bm:auth-change"))); await sleep(400);
    await p.$eval(".pp-thumbs", (l) => { l.scrollLeft = 0; }); await sleep(300);
    const still = await active(p);
    ok(inMenu.inDialog && still.inDialog && still.text === inMenu.text, "focus safety: with the menu sheet open, the refresh and an async render leave focus inside the dialog");
    await p.keyboard.press("Escape"); await sleep(300);
    const late = await p.$$eval("#photos img[data-path]", (l) => l.map((i) => ({ src: i.getAttribute("src"), tl: !!i.closest(".pp-thumbs") })));
    ok(late.length === 4 && late.filter((x) => x.tl).length === 3 && late.every((x) => token(x.src) > t0), "refresh: 11 minutes in, every img[data-path], timeline included, has a fresh token " + JSON.stringify(late.map((x) => token(x.src))) + " > " + t0);
    ok(bodies.every((x) => x.length <= 100), "signing: no createSignedUrls request asks for more than 100 paths");
    ok(ttls.length >= 2 && ttls.every((x) => typeof x === "number" && x > 0 && x <= 600), "signing: every sign request, the load's and the 8-minute refresh's, asks for a link that lives 600 seconds or less [" + [...new Set(ttls)].join(",") + " over " + ttls.length + "; " + bodies.length + " batches]");
    ok(!errors.length, "refresh: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- a broken thumbnail link is re-signed exactly once ----------
  {
    let bodies = null;
    const thumb = H.UID + "/s2_front_t.jpg";
    const { ctx, p } = await H.open(b, Object.assign({ desktop: true, before: async (c) => {
      bodies = signBodies(c);
      await c.route((u) => u.pathname.endsWith("/object/sign/progress-photos/" + thumb), (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"message":"Object not found"}' }));
    } }, PAGE));
    await sleep(1500);
    const asked = bodies.filter((x) => x.includes(thumb)).length;
    const el = await p.$eval('.pp-th[data-id="s2"] img', (i) => ({ src: i.getAttribute("src"), path: i.dataset.path }));
    ok(asked === 2, "retry: a thumbnail whose link fails (404) is signed again exactly once (2 sign requests name it in all) [" + asked + "]");
    ok(!el.src && el.path === thumb, "retry: when the new link fails too, the thumbnail falls back to the empty placeholder (no src)");
    await ctx.close();
  }

  // ---------- the full photo fails: thumbnail kept, message and Retry ----------
  {
    const full = H.UID + "/s3_front.jpg";
    const fullRe = (u) => u.pathname.endsWith("/object/sign/progress-photos/" + full);
    const { ctx, p } = await H.open(b, Object.assign({ desktop: true, before: async (c) => { await c.route(fullRe, (r) => r.fulfill({ status: 500, body: "fail" })); } }, PAGE));
    await sleep(1200);
    const msg = await H.text(p, ".pp-fullerr .pp-err");
    const src = await p.getAttribute(".pp-viewer .pp-frame .pp-img", "src");
    ok(msg === "Couldn’t load the full photo." && (await p.$('.pp-fullerr button[data-act="reload-full"]')) !== null, "full photo: a 500 on the full-size file shows 'Couldn’t load the full photo.' with a Retry button");
    ok(/s3_front_t\.jpg\?token=/.test(src || ""), "full photo: the thumbnail stays in the frame meanwhile");
    await ctx.unroute(fullRe);
    await p.focus('[data-act="reload-full"]');
    await p.keyboard.press("Enter"); await sleep(1500);
    const now = await p.$eval(".pp-viewer .pp-frame .pp-img", (i) => ({ src: i.getAttribute("src"), w: i.naturalWidth, done: i.complete }));
    ok(/s3_front\.jpg\?token=/.test(now.src || "") && now.w > 0 && (await p.$(".pp-fullerr")) === null, "full photo: Retry signs again and loads the full photo, and the message goes");
    const a = await active(p);
    ok(a.tag !== "BODY", "full photo: after Retry focus isn't lost to BODY [" + a.tag + "]");
    await ctx.close();
  }

  // ---------- slow links: a quick second scrub step never shows a false failure ----------
  // Each full photo fails only on its own link's result or its own load error, never because an earlier date's
  // (slower) link came back while its own is still being signed.
  {
    const { ctx, p, db, errors } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    db.delay["storage-sign"] = 400;
    await p.focus("[data-scrub]");
    await p.keyboard.press("ArrowLeft"); await sleep(150); await p.keyboard.press("ArrowLeft");
    let falseFail = false;
    for (let i = 0; i < 12; i++) { await sleep(100); falseFail = falseFail || await p.evaluate(() => !!document.querySelector(".pp-fullerr, .pp-frame img[data-failed]")); }
    await db.idle(); await sleep(300);
    const now = await p.$eval(".pp-viewer .pp-frame .pp-img", (i) => ({ src: i.getAttribute("src") || "", failed: i.hasAttribute("data-failed"), path: i.dataset.path }));
    ok(!falseFail && (await p.$(".pp-fullerr")) === null && !now.failed, "slow links: two quick scrub steps with 400 ms links show no 'Couldn’t load the full photo.' and mark nothing failed");
    ok(/\/s1_front\.jpg\?token=\d+$/.test(now.src) && now.path === H.UID + "/s1_front.jpg", "slow links: the full photo of the date scrubbed to ends up in src [" + now.src.replace(/^.*\//, "") + "]");
    ok(!errors.length, "slow links: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  // ---------- compare: picking the other side's date swaps them ----------
  {
    const { ctx, p } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    await p.click('[data-act="compare"]'); await sleep(300);
    const lab0 = await p.$$eval(".pp-cl b", (l) => l.map((x) => x.textContent));
    await p.click('.pp-th[data-id="s1"]'); await sleep(300);
    const lab1 = await p.$$eval(".pp-cl b", (l) => l.map((x) => x.textContent));
    const st = await p.evaluate(() => { const c = window.BMPhotos.state().cmp; return { a: c.a, b: c.b }; });
    ok(lab1.length === 2 && lab1[0] !== lab1[1] && st.a !== st.b && st.b === "s1" && st.a === "s3", "compare: picking the date the other side shows swaps the two instead of showing one date twice " + JSON.stringify([lab0, lab1, st]));
    ok((await live(p)) === "Swapped dates", "live: the swap announces 'Swapped dates'");
    await ctx.close();
  }

  // ---------- the measurement line: the person's side and unit ----------
  {
    const day = H.iso(2);
    const ms = [
      { kind: "arm", measured_on: day, value: 30, unit: "cm", side: "left", method: "mid_relaxed" },
      { kind: "arm", measured_on: day, value: 32, unit: "cm", side: "right", method: "mid_relaxed" },
      { kind: "waist", measured_on: day, value: 80, unit: "cm", method: "navel" },
      { kind: "hips", measured_on: day, value: 99, unit: "cm", method: "other_way" }
    ];
    const { ctx, p } = await H.open(b, Object.assign({ desktop: true, ms, init: () => { if (!sessionStorage.getItem("msPref")) { localStorage.setItem("bm.measure.v1", JSON.stringify({ side: "left", unit: "in" })); sessionStorage.setItem("msPref", "1"); } } }, PAGE));
    const line = await H.text(p, ".pp-ms");
    ok(line === "Waist 31.5 in · Upper arm (left) 11.8 in", "measurements: with side left and unit in, only the left arm shows, labelled 'Upper arm (left)', in inches; another method is left out [" + line + "]");
    await p.evaluate(() => { localStorage.setItem("bm.measure.v1", JSON.stringify({ side: "right" })); document.dispatchEvent(new Event("bm:auth-change")); });
    await sleep(300);
    const line2 = await H.text(p, ".pp-ms");
    ok(line2 === "Waist 31.5 in · Upper arm (right) 12.6 in", "measurements: with no unit chosen, a pound weight log means inches; side right shows the right arm [" + line2 + "]");
    await ctx.close();
  }

  // ---------- Adjust: Position buttons, by pointer and keyboard only (F11) ----------
  {
    const { ctx, p, db } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    const row = () => db.tables.progress_photos.find((x) => x.session_id === "s3" && x.angle === "front");
    await p.click(".pp-more"); await sleep(250); await p.click('[data-act="m-adjust"]'); await sleep(300);
    const labels = await p.$$eval(".pp-pos button", (l) => l.map((x) => x.getAttribute("aria-label")));
    ok(JSON.stringify(labels) === JSON.stringify(["Move photo up", "Move photo down", "Move photo left", "Move photo right"]) && (await p.$('.pp-pos[role="group"]')) !== null, "adjust: a Position group with 'Move photo up/down/left/right' buttons");
    // the arrows are pixel art, not text: a glyph outside the site's pixel font falls back to a system font
    const arrows = await p.$$eval(".pp-pos button", (l) => l.map((x) => ({ text: x.textContent.trim(), svg: x.querySelectorAll("svg[aria-hidden='true'] path").length, crisp: (x.querySelector("svg") || { getAttribute: () => "" }).getAttribute("shape-rendering") })));
    ok(arrows.length === 4 && arrows.every((a) => a.text === "" && a.svg === 1 && a.crisp === "crispEdges"), "adjust: the Position arrows are pixel-art icons with no text glyph " + JSON.stringify(arrows));
    const tr0 = await p.$eval(".pp-viewer .pp-frame .pp-img", (i) => i.style.transform);
    for (let i = 0; i < 5; i++) await p.click('[aria-label="Move photo right"]');
    const tr1 = await p.$eval(".pp-viewer .pp-frame .pp-img", (i) => i.style.transform);
    ok(/translate\(5(\.0+)?%/.test(tr1) && tr1 !== tr0, "adjust: each press moves the photo 1% at once [" + tr1 + "]");
    await p.click('[data-act="adj-save"]'); await sleep(500);
    ok(Math.abs(((row().adjust || {}).x || 0) - 0.05) < 1e-9, "adjust: 5 x 'Move photo right' then Save saves adjust.x 0.05 higher [" + JSON.stringify(row().adjust) + "]");
    // keyboard only: the menu, Adjust, the Position button, Save
    await p.focus(".pp-more"); await p.keyboard.press("Enter"); await sleep(250);
    const toAdj = await tabTo(p, () => document.activeElement.dataset.act === "m-adjust", 12);
    await p.keyboard.press("Enter"); await sleep(300);
    const toRight = await tabTo(p, () => document.activeElement.getAttribute("aria-label") === "Move photo right", 12);
    for (let i = 0; i < 5; i++) { await p.keyboard.press("Enter"); await sleep(30); }
    const stay = await active(p);
    const toSave = await tabTo(p, () => document.activeElement.dataset.act === "adj-save", 12);
    await p.keyboard.press("Enter"); await sleep(500);
    ok(toAdj && toRight && toSave && stay.label === "Move photo right" && Math.abs(row().adjust.x - 0.1) < 1e-9, "adjust: keyboard only (Tab and Enter) moves it 5 steps more and saves (adjust.x 0.1), focus staying on the button [" + JSON.stringify(row().adjust) + "]");
    // Escape closes Adjust (a non-modal dialog, so the browser sends it no 'cancel'): the unsaved steps are dropped and
    // focus goes to the photo's menu button, never BODY; also with focus on the page behind it
    const tr = () => p.$eval(".pp-viewer .pp-frame .pp-img", (i) => i.style.transform);
    const saved = await tr();
    await p.focus(".pp-more"); await p.keyboard.press("Enter"); await sleep(250);
    await tabTo(p, () => document.activeElement.dataset.act === "m-adjust", 12); await p.keyboard.press("Enter"); await sleep(300);
    await tabTo(p, () => document.activeElement.getAttribute("aria-label") === "Move photo right", 12);
    await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); await sleep(50);
    const moved = await tr();
    await p.keyboard.press("Escape"); await sleep(300);
    const e1 = { open: await p.evaluate(() => !!document.querySelector("dialog.pp-sheet[open]")), a: await active(p), tr: await tr() };
    ok(moved !== saved && !e1.open && e1.tr === saved && Math.abs(row().adjust.x - 0.1) < 1e-9, "adjust: Escape in the sheet closes it and drops the unsaved steps [" + JSON.stringify({ moved, saved, after: e1.tr }) + "]");
    ok(e1.a.act === "menu" && e1.a.tag !== "BODY", "adjust: after Escape focus is on the photo's menu button, never BODY [" + e1.a.tag + " " + e1.a.act + "]");
    await p.keyboard.press("Enter"); await sleep(250);
    await tabTo(p, () => document.activeElement.dataset.act === "m-adjust", 12); await p.keyboard.press("Enter"); await sleep(300);
    await p.focus('[data-act="angle"][data-v="front"]'); await p.keyboard.press("Escape"); await sleep(300);
    const e2 = { open: await p.evaluate(() => !!document.querySelector("dialog.pp-sheet[open]")), a: await active(p) };
    ok(!e2.open && e2.a.act === "angle" && e2.a.v === "front", "adjust: Escape with focus on the page behind it closes it too, and focus stays where it was [" + e2.a.tag + " " + e2.a.act + "]");
    await ctx.close();
  }

  // ---------- Adjust: every control is inside the sheet and takes taps, at 320, 360, 390 and 1280 wide ----------
  // (Adjust isn't modal, so the members tab bar is still on the page; nothing may cover or clip a control)
  for (const [w, h] of [[320, 568], [360, 780], [390, 844], [1280, 900]]) {
    const { ctx, p } = await H.open(b, Object.assign({}, PAGE, { viewport: { width: w, height: h } }));
    await p.click(".pp-more"); await sleep(250); await p.click('[data-act="m-adjust"]'); await sleep(400);
    const r = await p.evaluate(() => {
      const d = document.querySelector("dialog.pp-sheet[open]"), bad = [], seen = [];
      d.scrollLeft = 0;
      for (const c of d.querySelectorAll("button, input")) {
        c.scrollIntoView({ block: "nearest", inline: "nearest" });
        const dr = d.getBoundingClientRect(), q = c.getBoundingClientRect(), e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        const name = (c.getAttribute("aria-label") || c.textContent || "slider " + c.dataset.adj).trim().slice(0, 20); seen.push(name);
        if (q.left < dr.left - 0.5 || q.right > dr.right + 0.5 || q.left < 0 || q.right > innerWidth) bad.push(name + " outside the sheet or screen");
        else if (!(e === c || c.contains(e))) bad.push(name + " covered by " + (e ? e.tagName + "." + String(e.className.baseVal != null ? e.className.baseVal : e.className).split(" ")[0] : "nothing"));
      }
      return { bad, seen: seen.length, scrollW: d.scrollWidth - d.clientWidth };
    });
    ok(r.seen === 9 && !r.bad.length && r.scrollW <= 0, "adjust @" + w + ": all 9 controls (Close, 4 Position, Size, Rotate, Save, Reset) are inside the sheet, nothing covers them and the sheet doesn't scroll sideways" + (r.bad.length ? " (" + r.bad.join("; ") + ")" : "") + " [" + r.seen + " controls, " + r.scrollW + "px sideways]");
    await ctx.close();
  }

  // ---------- every drag has a single-pointer alternative (WCAG 2.5.7) ----------
  // Adjust's Position buttons and the camera's line buttons are tested above and in photos-camera; here, the two
  // remaining drags: one tap on the comparison sets the divider there, and one tap on the scrubber picks that date.
  {
    const { ctx, p, errors } = await H.open(b, Object.assign({ desktop: true }, PAGE));
    const before = await p.$eval("[data-scrub]", (r) => r.value);
    await p.$eval("[data-scrub]", (r) => r.scrollIntoView({ block: "center" }));
    const sb = await (await p.$("[data-scrub]")).boundingBox();
    await p.mouse.click(sb.x + 4, sb.y + sb.height / 2); await sleep(400);
    const scr = await p.evaluate(() => ({ v: document.querySelector("[data-scrub]").value, pressed: [...document.querySelectorAll('.pp-th[aria-pressed="true"]')].map((x) => x.dataset.id) }));
    ok(before === "2" && scr.v === "0" && scr.pressed.join() === "s1", "drag alternative: one tap at the scrubber's start (no drag) picks the earliest date [" + before + " -> " + scr.v + ", " + scr.pressed + "]");
    await p.click('[data-act="compare"]'); await sleep(600);
    await p.$eval(".pp-wipe", (w) => w.scrollIntoView({ block: "center" }));
    const fr = await (await p.$(".pp-wipe")).boundingBox();
    await p.mouse.click(fr.x + fr.width * 0.25, fr.y + fr.height * 0.5); await sleep(200);
    const v1 = +(await p.getAttribute(".pp-div", "aria-valuenow"));
    await p.mouse.click(fr.x + fr.width * 0.7, fr.y + fr.height * 0.3); await sleep(200);
    const v2 = +(await p.getAttribute(".pp-div", "aria-valuenow"));
    ok(Math.abs(v1 - 25) <= 1 && Math.abs(v2 - 70) <= 1, "drag alternative: one tap on the comparison (no drag) moves the divider to that point [" + v1 + ", " + v2 + "]");
    ok(!errors.length, "drag alternative: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }

  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
