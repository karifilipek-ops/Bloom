// Progress photos: the upload sheet's date default and what Save does when it's done.
//   1. Every picked photo gets a date as it's opened, whatever order or timing the photos finish in: the date in its
//      EXIF, else today (no EXIF, a HEIC-typed file, EXIF with a zero date, an EXIF block that can't be read).
//      Tony's iPhone case: 3 photos at once, the last one finishing last, and no date on it.
//   2. Save: when every photo saved, the sheet closes on the page with the saved photos (the newest date selected),
//      the 'Photos saved.' toast (the camera's copy), and focus on the photo's menu button. When something is left
//      (a failed photo), the sheet stays open with it and its Retry.
//   BASE=http://localhost:8765 node tests/photos-upload.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep, iso = H.iso;
const until = async (fn, ms) => { const end = Date.now() + (ms || 5000); while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
const dates = (p) => p.$$eval("dialog.pp-sheet input[name=up-date]", (x) => x.map((i) => i.value));
const list = (e) => (e.length ? " [" + e.join("; ") + "]" : "");
const sheetOpen = (p) => p.evaluate(() => { const d = document.querySelector("dialog.pp-sheet"); return !!(d && d.open); });
const EXIF_DAY = "2026-11-20";                                                  // the date in exif.jpg

// A JPEG (fig1.jpg) with an APP1 Exif block put in after SOI. tiff: the TIFF bytes after "Exif\0\0".
function withExif(tiff) {
  const jpg = H.img("fig1.jpg"), body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.alloc(4); head.writeUInt16BE(0xFFE1, 0); head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpg.slice(0, 2), head, body, jpg.slice(2)]);
}
// little-endian TIFF: IFD0 with one entry (the Exif IFD pointer), the Exif IFD with DateTimeOriginal = dt
function tiffWithDate(dt) {
  const b = Buffer.alloc(8 + 18 + 18 + 20);
  b.write("II", 0, "latin1"); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4);
  b.writeUInt16LE(1, 8); b.writeUInt16LE(0x8769, 10); b.writeUInt16LE(4, 12); b.writeUInt32LE(1, 14); b.writeUInt32LE(26, 18); b.writeUInt32LE(0, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(0x9003, 28); b.writeUInt16LE(2, 30); b.writeUInt32LE(20, 32); b.writeUInt32LE(44, 36); b.writeUInt32LE(0, 40);
  b.write(dt + "\0", 44, "latin1");
  return b;
}
// an Exif block whose first IFD offset points far past the end: reading it throws (RangeError)
function tiffBroken() { const b = Buffer.alloc(8); b.write("II", 0, "latin1"); b.writeUInt16LE(42, 2); b.writeUInt32LE(0x7FFFFF00, 4); return b; }

// The test hook: decoding a file whose name starts with "late" waits until window.__releaseLate() (only its first
// decode, when it's picked; Save decodes it again without waiting), so that photo finishes last, deterministically.
const HOLD = () => {
  const orig = window.createImageBitmap; let release; const gate = new Promise((r) => { release = r; }); const held = {};
  window.__releaseLate = () => release(); window.__lateHeld = () => Object.keys(held).length;
  window.createImageBitmap = function (src) {
    const args = arguments, n = src && src.name;
    if (n && /^late/.test(n) && !held[n]) { held[n] = 1; return gate.then(() => orig.apply(window, args)); }
    return orig.apply(window, args);
  };
};

async function openUpload(p) { await p.click('[data-act="add"]'); await sleep(150); await p.click('.pp-sheet [data-act="upload"]'); await sleep(150); }
async function settled(p) {
  return until(() => p.evaluate(() => document.querySelectorAll(".pp-ui").length > 0 && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading"))), 8000);
}

(async () => {
  const b = await chromium.launch();
  const TODAY = iso(0);

  console.log("1. Every picked photo gets a date (EXIF, else today), whatever finishes last");
  { const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/", init: HOLD, sessions: [[H.D30, "s1"]], photos: [["s1", "front", "fig0.jpg"]] });
    await openUpload(p);
    // Tony's case: 3 camera-roll photos at once. One with an EXIF date, one without EXIF, and an iPhone HEIC-typed
    // photo (no EXIF this page can read) that finishes last.
    await p.setInputFiles("input[data-files]", [file("IMG_0001.jpg", "image/jpeg", H.img("exif.jpg")), file("IMG_0002.jpg", "image/jpeg", H.img("fig0.jpg")),
      file("late_IMG_0003.heic", "image/heic", H.img("fig2.jpg"))]);
    const twoFirst = await until(async () => { const s = await states(p); return s.length === 3 && s[0] === "ready" && s[1] === "ready" && s[2] === "reading"; }, 8000);
    const held = await p.evaluate(() => window.__lateHeld());
    ok(twoFirst && held === 1, "the test hook holds the third photo's decode: the first two are ready while it's still reading (" + (await states(p)).join(",") + ")");
    await p.evaluate(() => window.__releaseLate()); await settled(p);
    const d = await dates(p), st = await states(p);
    ok(st.join() === "ready,ready,ready", "all three photos open (" + st.join(",") + ")");
    ok(d[0] === EXIF_DAY, "3 at once: the photo with an EXIF date gets that date (" + d[0] + ")");
    ok(d[1] === TODAY, "3 at once: the photo with no EXIF gets today's date (" + d[1] + ")");
    ok(d[2] === TODAY, "3 at once: the HEIC-typed photo that finishes last gets today's date too (" + d[2] + ")");
    const txt = await H.text(p, "dialog.pp-sheet");
    ok(!/Pick the date|add a date/i.test(txt) && !(await p.$("dialog.pp-sheet .pf-err")), "3 at once: no 'Pick the date' or other date error on any photo");
    const save = await p.$('dialog.pp-sheet [data-act="up-save"]');
    ok(save && !(await save.isDisabled()), "3 at once: Save is enabled without typing a date");
    // Save works as picked: nothing asks for a date, and each photo is saved on its own date
    await p.click('[data-act="up-save"]');
    const asked = await p.evaluate(() => [...document.querySelectorAll("dialog.pp-sheet .pp-ust, dialog.pp-sheet .pf-err")].map((e) => e.textContent).filter((x) => /date/i.test(x)));
    ok(!asked.length, "3 at once: Save doesn't stop to ask for a date ('Pick the date this was taken.') on any photo" + list(asked));
    await until(async () => db.tables.progress_photos.length === 4, 15000);
    const on = (day) => { const s = db.tables.progress_photo_sessions.find((x) => x.taken_on === day); return s ? db.tables.progress_photos.filter((x) => x.session_id === s.id).map((x) => x.angle).sort().join(",") : ""; };
    ok(on(EXIF_DAY) === "front" && on(TODAY) === "back,side", "Save as picked: the front is saved on " + EXIF_DAY + ", the side and back on today (" + on(EXIF_DAY) + " | " + on(TODAY) + ")");
    ok(!errors.length, "3 at once: no page errors" + list(errors));
    await ctx.close(); }

  { const { ctx, p, errors } = await H.open(b, { path: "/progress-photos/", sessions: [[H.D30, "s1"]], photos: [["s1", "front", "fig0.jpg"]] });
    await openUpload(p);
    await p.setInputFiles("input[data-files]", [file("zero.jpg", "image/jpeg", withExif(tiffWithDate("0000:00:00 00:00:00"))), file("broken.jpg", "image/jpeg", withExif(tiffBroken())),
      file("valid.jpg", "image/jpeg", withExif(tiffWithDate("2025:06:01 07:30:00")))]);
    await settled(p);
    const d = await dates(p), labels = await p.$$eval(".pp-ui label.ms-f span", (x) => x.map((e) => e.textContent));
    ok(d[0] === TODAY && labels[0] === "When was this taken?", "EXIF date 0000:00:00 00:00:00 (zero): today's date, labelled as a question (" + d[0] + ", " + labels[0] + ")");
    ok(d[1] === TODAY && labels[1] === "When was this taken?", "an EXIF block that can't be read (the read throws): today's date (" + d[1] + ")");
    ok(d[2] === "2025-06-01" && labels[2] === "Date taken (from the photo)", "a valid EXIF date still wins over today (" + d[2] + ")");
    ok(!(await p.$eval('dialog.pp-sheet [data-act="up-save"]', (x) => x.disabled)), "zero, unreadable and valid EXIF: Save is enabled without typing");
    ok(!errors.length, "EXIF edge cases: no page errors" + list(errors));
    await ctx.close(); }

  console.log("2. Save: closes when every photo saved; stays open when something is left");
  { const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/", sessions: [[H.D60, "s0"]], photos: [["s0", "front", "fig0.jpg"]] });
    await openUpload(p);
    // today's front first, then the EXIF photo (Nov 20) as the side: the last one saved is the older date
    await p.setInputFiles("input[data-files]", [file("a.jpg", "image/jpeg", H.img("fig1.jpg")), file("b.jpg", "image/jpeg", H.img("exif.jpg"))]);
    await settled(p);
    await p.focus('[data-act="up-save"]'); await p.keyboard.press("Enter");
    const closed = await until(async () => !(await sheetOpen(p)), 15000);
    const n = db.tables.progress_photos.length;
    ok(closed && n === 3, "all saved: the sheet closes by itself, no Done to tap (" + n + " photos in the database)");
    const sel = await p.evaluate(() => { const th = document.querySelector('.pp-th[aria-pressed="true"]'); return th ? th.getAttribute("data-id") : null; });
    const today = db.tables.progress_photo_sessions.find((s) => s.taken_on === TODAY);
    ok(today && sel === today.id && (await p.$$(".pp-th")).length === 3, "all saved: Progress photos shows the saved dates with the newest (today) selected");
    const shown = await p.evaluate(() => { const im = document.querySelector(".pp-frame img, .pp-view img"); return im ? im.getAttribute("alt") || "" : ""; });
    ok(/^Front photo, /.test(shown) && !/Nov 20/.test(shown), "all saved: the newest saved photo (today's front) is the one on the page (" + shown + ")");
    await until(() => p.evaluate(() => !!document.querySelector(".bm-toast.on")), 3000);
    const toast = await p.evaluate(() => { const e = document.querySelector(".bm-toast.on"); return e ? [e.textContent, e.getAttribute("role")] : null; });
    ok(toast && toast[0] === "Photos saved." && toast[1] === "status", "all saved: the toast says 'Photos saved.' (the camera's copy), announced as a status (" + JSON.stringify(toast) + ")");
    const f = await p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, act: a.getAttribute("data-act"), inSheet: !!a.closest("dialog"), on: a.isConnected }; });
    ok(f.tag !== "BODY" && f.act === "menu" && !f.inSheet && f.on, "all saved: focus goes to the photo's menu button on the page, never BODY (" + JSON.stringify(f) + ")");
    ok(!errors.length, "all saved: no page errors" + list(errors));
    await ctx.close(); }

  { // the first photos of an empty page: the sheet closes onto the new photo, with focus on its menu button
    const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/" });
    await openUpload(p);
    await p.setInputFiles("input[data-files]", [file("a.jpg", "image/jpeg", H.img("fig1.jpg"))]);
    await settled(p);
    await p.click('[data-act="up-save"]');
    const closed = await until(async () => !(await sheetOpen(p)), 15000);
    const f = await p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, act: a.getAttribute("data-act") }; });
    ok(closed && db.tables.progress_photos.length === 1 && (await p.$$(".pp-th")).length === 1 && f.act === "menu",
      "first photo on an empty page: the sheet closes onto the photo, focus on its menu button (" + JSON.stringify(f) + ")");
    ok(!errors.length, "first photo: no page errors" + list(errors));
    await ctx.close(); }

  { const { ctx, p, db, errors } = await H.open(b, { path: "/progress-photos/", sessions: [[H.D60, "s0"]], photos: [["s0", "front", "fig0.jpg"]] });
    await openUpload(p);
    await p.setInputFiles("input[data-files]", [file("a.jpg", "image/jpeg", H.img("fig1.jpg")), file("b.jpg", "image/jpeg", H.img("fig2.jpg"))]);
    await settled(p);
    db.failNext.storage = 1;                                                     // the first photo's upload fails
    await p.click('[data-act="up-save"]');
    await until(async () => { const s = await states(p); return s.length === 2 && s.every((x) => x === "saved" || x === "failed"); }, 15000); await sleep(400);
    const st = await states(p);
    ok((await sheetOpen(p)) && st.join() === "failed,saved", "one failed: the sheet stays open with the failed photo and the saved one (" + st.join(",") + ")");
    ok(!!(await p.$('dialog.pp-sheet .pp-ui.failed [data-act="up-retry"]')) && !!(await p.$('dialog.pp-sheet [data-act="up-save"]')), "one failed: its Retry (and Save) are there to finish it");
    ok(!(await p.evaluate(() => { const e = document.querySelector(".bm-toast.on"); return e && e.textContent === "Photos saved."; })), "one failed: no 'Photos saved.' toast");
    await p.click('[data-act="up-retry"]');
    const closed = await until(async () => !(await sheetOpen(p)), 15000);
    ok(closed && db.tables.progress_photos.length === 3, "Retry saves the last one: now everything saved, the sheet closes");
    ok(!errors.length, "one failed: no page errors" + list(errors));
    await ctx.close(); }

  await b.close();
  t.done();
})().catch((e) => { console.log("  FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
