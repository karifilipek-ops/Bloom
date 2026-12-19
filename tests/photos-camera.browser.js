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
