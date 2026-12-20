// The progress-photos camera as a modal (F11): focus moves in and stays in, the page behind is inert (but never the
// toast), focus goes back on close, the sheets it opens are usable; and the guide lines move without dragging.
// The camera is Chromium's fake camera.
//   BASE=http://localhost:8765 node tests/photos-camera.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;
const PHOTOS = { path: "/progress-photos/", sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] };
const inCam = (p) => p.evaluate(() => { const c = document.querySelector(".cam"); return !!(c && document.activeElement && c.contains(document.activeElement)); });
const noInert = (p) => p.evaluate(() => document.querySelectorAll("[inert]").length === 0);

(async () => {
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  { // focus in, Tab trapped, page inert, toast never inert, focus back on close
    const { ctx, p, errors } = await H.open(b, PHOTOS);
    await p.evaluate(() => window.BMAuth.toast("before"));        // a toast element that already exists when the camera opens
    await p.focus('[data-act="add"]'); await p.keyboard.press("Enter"); await sleep(200);
    await p.click('.pp-sheet [data-act="camera"]'); await sleep(2500);
    ok(await p.isVisible(".cam"), "camera: it opens");
    ok(await inCam(p), "camera modal: focus moves inside the camera when it opens");
    ok(await p.evaluate(() => document.activeElement.classList.contains("cam-shutter")), "camera modal: with the camera running, focus is on the shutter");
    let out = 0;
    for (let i = 0; i < 30; i++) { await p.keyboard.press(i % 7 === 6 ? "Shift+Tab" : "Tab"); if (!(await inCam(p))) out++; }
    ok(out === 0, "camera modal: 30 Tab presses never leave the camera (" + out + " outside)");
    ok(await p.evaluate(() => document.querySelector("main").hasAttribute("inert") && document.querySelector("#sky").hasAttribute("inert")), "camera modal: the page behind (main) is inert");
    ok(await p.evaluate(() => !document.querySelector(".cam").closest("[inert]")), "camera modal: the camera itself is not inert");
    await p.evaluate(() => window.BMAuth.toast("x")); await sleep(100);
    ok(await p.evaluate(() => { const e = document.querySelector(".bm-toast"); return !!e && e.textContent === "x" && e.closest("[inert]") === null; }), "camera modal: A.toast('x') while open: the .bm-toast element has no inert ancestor");
    ok(await p.evaluate(() => { const e = document.querySelector(".bm-toast"); return !!e && e.getAttribute("role") === "status" && !e.closest("[aria-hidden=true]"); }), "camera modal: the toast is announced while the camera is open (role=status, not hidden from assistive tech)");
    await p.keyboard.press("Escape"); await sleep(300);
    ok(!(await p.$(".cam")), "camera: Escape closes it");
    ok(await noInert(p), "camera modal: on close, inert is removed from every element");
    ok(await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-act") === "add"), "camera modal: on close, focus returns to the control that opened it (Add photos)");
    // opened again from a focused button, closed with the Close button
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(2000);
    await p.click('.cam [data-a="close"]'); await sleep(300);
    ok(!(await p.$(".cam")) && await noInert(p) && await p.evaluate(() => document.activeElement.getAttribute("data-act") === "add"), "camera modal: Close also removes every inert and gives focus back");
    ok(!errors.length, "camera modal: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // no camera: focus on Close; Upload photos opens a sheet that works (nothing left inert)
    const deny = () => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })); };
    const { ctx, p } = await H.open(b, Object.assign({ init: deny }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(800);
    ok(/Camera access is off/.test(await H.text(p, ".cam-msg")) && await p.evaluate(() => document.activeElement.getAttribute("data-a") === "close"), "camera modal: without a camera, focus is on Close camera");
    for (let i = 0; i < 4; i++) await p.keyboard.press("Tab");
    ok(await inCam(p), "camera modal: without a camera, Tab still stays inside");
    await p.click('.cam [data-a="upload"]'); await sleep(400);
    ok(!(await p.$(".cam")) && await p.isVisible("dialog.pp-sheet[open]") && /Upload photos/.test(await H.text(p, ".pp-sheet")), "camera > Upload photos: the upload sheet opens");
    ok(await noInert(p), "camera > Upload photos: nothing is left inert");
    const first = await p.evaluate(() => { const bt = document.querySelector("dialog.pp-sheet[open] button"); bt.focus(); return { focused: document.activeElement === bt, act: bt.getAttribute("data-act") }; });
    ok(first.focused, "camera > Upload photos: the upload sheet's first button can be focused (" + first.act + ")");
    await p.keyboard.press("Enter"); await sleep(300);
    ok(!(await p.isVisible("dialog.pp-sheet[open]")), "camera > Upload photos: the upload sheet's first button can be activated (Enter closes the sheet)");
    await ctx.close(); }

  // focus is never dropped to the page while the camera is open: the shutter, the countdown, review and 'Use photo'
  const focusName = (p) => p.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute("data-a") || a.tagName) : "none"; });
  for (const timer of [0, 3, 10]) {
    const setTimer = "localStorage.setItem('bm.photo.timer', '" + timer + "')";
    const { ctx, p, errors } = await H.open(b, Object.assign({ init: setTimer }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(2000);
    await p.focus(".cam-shutter"); await p.keyboard.press("Enter"); await sleep(300);
    if (timer) {
      ok(await inCam(p) && await focusName(p) === "cancel", "camera focus (timer " + timer + "): during the countdown, focus is on Cancel inside the camera (" + await focusName(p) + ")");
      if (timer === 10) {
        await p.keyboard.press("Escape"); await sleep(200);
        ok(await p.isVisible(".cam") && !(await p.$(".cam-count")) && await p.evaluate(() => window.BMCamera._state().count === 0), "camera focus (timer 10): Escape during the countdown cancels it");
        ok(await inCam(p) && await focusName(p) === "shutter", "camera focus (timer 10): after the countdown is cancelled, focus is back on the shutter (" + await focusName(p) + ")");
        await p.keyboard.press("Escape"); await sleep(300);
        ok(!(await p.$(".cam")) && await noInert(p), "camera focus (timer 10): a second Escape closes the camera");
        ok(!errors.length, "camera focus (timer 10): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
        await ctx.close(); continue;
      }
      await sleep(timer * 1000 + 600);
    } else await sleep(600);
    ok(await p.isVisible(".cam-shot") && await inCam(p) && await focusName(p) === "use", "camera focus (timer " + timer + "): in review, focus is on 'Use photo' inside the camera (" + await focusName(p) + ")");
    await p.keyboard.press("Enter"); await sleep(150);
    ok(await inCam(p) && await focusName(p) !== "BODY", "camera focus (timer " + timer + "): after 'Use photo', focus stays inside the camera, never on the page (" + await focusName(p) + ")");
    await sleep(1500);
    ok(await focusName(p) === "shutter", "camera focus (timer " + timer + "): once the camera runs again, focus is on the shutter for the next angle (" + await focusName(p) + ")");
    if (timer === 0) {
      // focus pushed to the page from script: Tab comes back into the camera, and Escape still closes it
      await p.evaluate(() => document.activeElement.blur());
      ok(await focusName(p) === "BODY", "camera keys: (setup) focus is on the page");
      await p.keyboard.press("Tab"); await sleep(50);
      ok(await inCam(p), "camera keys: with focus on the page, Tab moves it into the camera");
      await p.evaluate(() => document.activeElement.blur());
      await p.keyboard.press("Escape"); await sleep(200);
      ok(await p.isVisible(".cam-msg") && /Discard 1 photo/.test(await H.text(p, ".cam-msg")), "camera keys: with focus on the page, Escape still reaches the camera (it asks before discarding the photo)");
      ok(await inCam(p) && await focusName(p) === "keep", "camera keys: the discard question takes focus (Keep)");
      const al = await p.evaluate(() => { const q = document.querySelector(".cam-msg"), r = q && q.querySelector("[role=alert]"); return { box: q ? q.getAttribute("role") : "none", tag: r ? r.tagName : "", text: r ? r.textContent : "" }; });
      ok(al.box === null && al.tag === "P" && /^Discard 1 photo/.test(al.text), "camera live: the discard question is announced from its message alone (role=alert on the <p>, not the box with Keep and Discard) [" + JSON.stringify(al) + "]");
      await p.keyboard.press("Enter"); await sleep(150);
      ok(!(await p.$(".cam-msg")) && await inCam(p), "camera keys: Keep closes the question and focus stays in the camera");
    }
    ok(!errors.length, "camera focus (timer " + timer + "): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close();
  }

  { // F6 focus safety: renders of the page behind the open camera (an auth change, the timeline signing thumbnails as
    // they scroll into view) never pull focus out of the camera
    const { ctx, p, errors } = await H.open(b, Object.assign({}, PHOTOS, { sessions: [[H.D60, "s0"], [H.D30, "s1"]], photos: [["s0", "front", "fig0.jpg"], ["s1", "front", "exif.jpg"]] }));
    await p.focus('[data-act="add"]'); await p.keyboard.press("Enter"); await sleep(200);
    await p.click('.pp-sheet [data-act="camera"]'); await sleep(2500);
    const before = await focusName(p);
    let renders = 0;
    await p.evaluate(() => { const r = document.getElementById("photos"); new MutationObserver(() => { window.__renders = (window.__renders || 0) + 1; }).observe(r, { childList: true }); });
    for (let i = 0; i < 3; i++) { await p.evaluate(() => document.dispatchEvent(new Event("bm:auth-change"))); await sleep(250); }
    await p.$eval(".pp-thumbs", (l) => { l.scrollLeft = l.scrollWidth; }); await sleep(300);
    await p.$eval(".pp-thumbs", (l) => { l.scrollLeft = 0; }); await sleep(300);
    renders = await p.evaluate(() => window.__renders || 0);
    ok(before === "shutter" && renders >= 3 && await inCam(p) && await focusName(p) === "shutter", "camera focus safety: three renders of the page behind and a timeline scroll leave focus on the shutter inside .cam (" + before + " -> " + await focusName(p) + ", " + renders + " renders)");
    ok(!errors.length, "camera focus safety: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close();
  }

  { // a dialog that already exists (closed) when the camera opens is not made inert, so it works if opened over the camera
    const { ctx, p, errors } = await H.open(b, PHOTOS);
    await p.evaluate(() => {
      const d = document.createElement("dialog"); d.id = "later"; d.innerHTML = '<p>Later</p><button type="button" id="later-b">OK</button>';
      document.body.appendChild(d); window.__laterClicks = 0;
      d.querySelector("button").addEventListener("click", () => { window.__laterClicks++; });
    });
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(2000);
    ok(await p.evaluate(() => !document.getElementById("later").hasAttribute("inert") && document.querySelector("main").hasAttribute("inert")), "camera modal: a closed <dialog> is not made inert (the page behind still is)");
    await p.evaluate(() => document.getElementById("later").showModal()); await sleep(100);
    const focused = await p.evaluate(() => { const bt = document.getElementById("later-b"); bt.focus(); return document.activeElement === bt; });
    ok(focused, "camera modal: a dialog opened over the camera from page script: its button can be focused");
    let clicked = true; try { await p.click("#later-b", { timeout: 2000 }); } catch (e) { clicked = false; }
    ok(clicked && await p.evaluate(() => window.__laterClicks === 1), "camera modal: a dialog opened over the camera from page script: its button can be clicked");
    ok(!errors.length, "camera modal (dialog over it): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // A21b: today's front saved from another device while the camera is open. The camera has no Replace box, so its
    // photo_exists line says what really works there: Save again (the camera keeps the shot, re-reads the date, and its
    // next Save sends p_replace true).
    const { ctx, p, db, errors } = await H.open(b, PHOTOS);
    const bodies = []; p.on("request", (r) => { if (r.url().includes("/rest/v1/rpc/save_progress_photo")) { try { bodies.push(JSON.parse(r.postData() || "{}")); } catch (e) {} } });
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(2500);
    await p.evaluate(() => { localStorage.setItem("bm.photo.timer", "0"); window.BMCamera._state().timer = 0; });
    for (let i = 0; i < 3 && !/Front/.test(await H.text(p, '[data-a="angle"]')); i++) { await p.click('[data-a="angle"]'); await sleep(100); }
    await p.click('[data-a="shutter"]'); await sleep(900); await p.click('[data-a="use"]'); await sleep(1200);
    const day = await p.evaluate(() => { const d = new Date(); return { iso: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"), short: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) }; });
    const other = { path: H.UID + "/other_front.jpg", thumb: H.UID + "/other_front_t.jpg" };
    db.tables.progress_photo_sessions.push({ id: "other", user_id: H.UID, taken_on: day.iso });
    db.tables.progress_photos.push({ id: "ph-other", user_id: H.UID, session_id: "other", angle: "front", path: other.path, thumb_path: other.thumb, mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null });
    db.files[other.path] = { type: "image/jpeg", body: H.img("exif.jpg") }; db.files[other.thumb] = { type: "image/jpeg", body: H.img("exif.jpg") };
    const want = "A front photo for " + day.short + " is already saved (maybe from another device). Tap Save again to replace it.";
    await p.click('[data-a="save"]');
    for (let i = 0; i < 80 && !(await p.$(".cam-note[role=alert]")); i++) await sleep(100);
    const note = await H.text(p, ".cam-note[role=alert]");
    ok(note === "Front: " + want && !/Tick Replace/.test(note) && await p.isVisible(".cam") && bodies.length === 1 && bodies[0].p_replace === false,
      "camera photo_exists: the alert is exactly 'Front: A front photo for <today> is already saved (maybe from another device). Tap Save again to replace it.', never 'Tick Replace', and the shot stays (" + note + ")");
    const tray = await H.text(p, ".cam-tray ul");
    ok(/Front \(replaces\)/.test(tray), "camera photo_exists: the camera keeps the shot and now marks it as replacing today’s front (" + tray + ")");
    const saveLabel = await H.text(p, '.cam [data-a="save"]');
    ok(/^Save\b/.test(saveLabel), "camera photo_exists: the button the line names is labelled Save (" + saveLabel + ")");
    await p.click('[data-a="save"]');
    for (let i = 0; i < 80 && await p.$(".cam"); i++) await sleep(100);
    await sleep(300); await db.idle();
    const toast = await H.text(p, ".bm-toast");
    const rows = db.tables.progress_photos.filter((x) => x.session_id === "other" && x.angle === "front"), last = bodies[bodies.length - 1] || {};
    ok(!(await p.$(".cam")) && toast === "Photos saved." && bodies.length === 2 && last.p_replace === true && rows.length === 1 && rows[0].source === "camera" && !db.files[other.path],
      "camera photo_exists, then Save again: save_progress_photo is sent with p_replace true, the other device's front is replaced, and the camera closes with 'Photos saved.' (" + toast + ", " + bodies.map((x) => x.p_replace).join(",") + ")");
    ok(!errors.length, "camera photo_exists: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // the lines move without dragging
    const { ctx, p } = await H.open(b, PHOTOS);
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]'); await sleep(2000);
    await p.click('[data-a="guides"]'); await p.click('[data-a="g-move"]'); await sleep(100);
    const labels = await p.$$eval(".cam-line-b", (bs) => bs.map((x) => x.getAttribute("aria-label") + "=" + x.textContent));
    ok(labels.join("|") === "Move eye line up=▲|Move eye line down=▼|Move knee line up=▲|Move knee line down=▼", "Move lines: ▲ and ▼ buttons beside each line, labelled 'Move eye line up' and so on (" + labels.join(", ") + ")");
    const g0 = await p.evaluate(() => window.BMCamera._state() && (JSON.parse(localStorage.getItem("bm.photo.guides") || "{}").front || { eye: 0.12, knee: 0.74 }));
    for (let i = 0; i < 3; i++) await p.click('.cam-line-b[data-a="line-up"][data-ln="eye"]');
    const g1 = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.photo.guides")).front);
    ok(Math.abs((g0.eye - g1.eye) - 0.03) < 1e-9, "Move lines: the eye line ▲ clicked 3 times lowers the stored guide eye value by 0.03 (" + g0.eye + " to " + g1.eye + ")");
    const top = await p.$eval('.cam-h[data-line="eye"]', (e) => e.style.top);
    ok(Math.abs(parseFloat(top) - g1.eye * 100) < 0.01, "Move lines: the eye line is drawn where it is stored (" + top + ")");
    await p.focus('.cam-line-b[data-a="line-down"][data-ln="knee"]'); await p.keyboard.press("Enter"); await p.keyboard.press("Space");
    const g2 = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.photo.guides")).front);
    ok(Math.abs((g2.knee - g0.knee) - 0.02) < 1e-9 && await p.evaluate(() => document.activeElement.matches('.cam-line-b[data-a="line-down"][data-ln="knee"]')), "Move lines: keyboard only, the knee line ▼ moves it down 0.01 per press and keeps focus");
    await ctx.close(); }

  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
