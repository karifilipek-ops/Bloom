// Progress photos: the client reconcile (F5: once a day, in 1,000-name pages, batches of 100, never while a photo is
// uploading or checking), what every upload sends (F4: cache-control max-age=300), the measurements sheet's copy for the
// database's future-date guard (F5), reduced motion (F11), and the fake project's modes no other photo suite drives
// (F12): photo_usage counted from db.limits, a failed Storage list (failNext 'storage-list'), and db.member flipped back.
//   BASE=http://localhost:8765 node tests/photos-sync.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep, iso = H.iso, UID = H.UID;
const STAMP = "bm.photos.reconciled." + UID;
const until = async (fn, ms) => { const end = Date.now() + (ms || 5000); while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
const EXIF = () => file("exif.jpg", "image/jpeg", H.img("exif.jpg"));        // EXIF date 2026-11-20: date filled, angle front
const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
const list = (e) => (e.length ? " [" + e.join("; ") + "]" : "");
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const HOUR = 3600000;
const mineFiles = (db) => Object.keys(db.files).filter((k) => k.startsWith(UID + "/"));
const stamp = (p) => p.evaluate((k) => localStorage.getItem(k), STAMP);
const ONE = { path: "/progress-photos/", sessions: [[H.D30, "s1"]], photos: [["s1", "front", "fig0.jpg"]] };
const INTRO = () => { if (!sessionStorage.getItem("msPrefs")) { localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true, side: "right", unit: "in" })); sessionStorage.setItem("msPrefs", "1"); } };

async function openUpload(p) { await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="upload"]'); await sleep(150); }
async function pick(p, files) {
  await p.setInputFiles("input[data-files]", files);
  await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
  await sleep(100);
}
// what the page sends to Storage: list bodies and DELETE bodies
function watchStorage(ctx) {
  const seen = { lists: [], deletes: [], listed: 0 };
  ctx.on("response", (r) => { if (/\/storage\/v1\/object\/list\/progress-photos/.test(r.url())) seen.listed++; });
  ctx.on("request", (r) => {
    const u = r.url();
    if (r.method() === "POST" && /\/storage\/v1\/object\/list\/progress-photos/.test(u)) { try { seen.lists.push(JSON.parse(r.postData() || "{}")); } catch (e) { seen.lists.push({}); } }
    if (r.method() === "DELETE" && /\/storage\/v1\/object\/progress-photos$/.test(u.split("?")[0])) { try { seen.deletes.push(JSON.parse(r.postData() || "{}").prefixes || []); } catch (e) { seen.deletes.push([]); } }
  });
  return seen;
}

(async () => {
  const b = await chromium.launch();

  console.log("1. The client reconcile (F5)");
  { const db = H.seed(ONE);
    const ph = db.tables.progress_photos[0];
    ph.mask_path = UID + "/s1_front_m.png"; db.files[ph.mask_path] = { type: "image/png", body: Buffer.from("png"), created_at: ago(30 * 24 * HOUR) };
    for (let i = 0; i < 1005; i++) db.files[UID + "/old" + String(i).padStart(4, "0") + ".jpg"] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(2 * HOUR) };
    db.files[UID + "/fresh.jpg"] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(10 * 60000) };
    const other = "99999999-0000-0000-0000-000000000009/theirs.jpg"; db.files[other] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(5 * HOUR) };
    let seen;
    const { ctx, p, errors } = await H.open(b, Object.assign({ db, wait: 300, before: async (c) => { seen = watchStorage(c); } }, ONE));
    await until(async () => !!(await stamp(p)), 20000);
    const left = mineFiles(db);
    ok(!left.some((k) => /\/old\d{4}\.jpg$/.test(k)), "reconcile: every unreferenced file over an hour old is removed (1,005 of them; " + left.filter((k) => /\/old/.test(k)).length + " left)");
    ok(!!db.files[UID + "/fresh.jpg"], "reconcile: an unreferenced file from 10 minutes ago is kept (a save may still be on its way)");
    ok(!!db.files[ph.path] && !!db.files[ph.thumb_path] && !!db.files[ph.mask_path], "reconcile: the files a photo row names (path, thumb_path and mask_path) are kept");
    ok(!!db.files[other], "reconcile: another account's file is untouched");
    ok(seen.lists.length === 3 && seen.lists.every((l) => l.prefix === UID && l.limit === 1000) && seen.lists.map((l) => l.offset).join() === "0,1000,1009",
      "reconcile: the folder '<uid>' is listed 1,000 names at a time until a page comes back empty (offsets " + seen.lists.map((l) => l.offset).join() + ")");
    const all = [].concat(...seen.deletes);
    ok(seen.deletes.length === 11 && seen.deletes.every((d) => d.length > 0 && d.length <= 100) && all.length === 1005,
      "reconcile: removed in batches of at most 100 (" + seen.deletes.map((d) => d.length).join(",") + ")");
    ok(all.every((x) => x.startsWith(UID + "/")) && all.every((x) => /\/old\d{4}\.jpg$/.test(x)), "reconcile: every DELETE body path starts with '<uid>/' and names an unreferenced old file (full paths built from the relative names)");
    const st = +(await stamp(p));
    ok(st > Date.now() - 60000 && st <= Date.now(), "reconcile: the time it ran is stored in bm.photos.reconciled.<uid>");
    // within 24 h: nothing is listed or removed
    db.files[UID + "/later.jpg"] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(3 * HOUR) };
    const l0 = seen.lists.length, d0 = seen.deletes.length;
    await p.reload(); await sleep(3000);
    ok(seen.lists.length === l0 && seen.deletes.length === d0 && !!db.files[UID + "/later.jpg"], "reconcile: a reload within 24 h lists nothing and removes nothing");
    // a day later it runs again
    await p.evaluate((k) => localStorage.setItem(k, String(Date.now() - 25 * 3600000)), STAMP);
    await p.reload(); await until(async () => !db.files[UID + "/later.jpg"], 10000);
    ok(!db.files[UID + "/later.jpg"] && seen.lists.length > l0 && !!db.files[UID + "/fresh.jpg"], "reconcile: once the stored time is over 24 h old, the next load runs it again");
    ok(!errors.length, "reconcile: no page errors" + list(errors));
    await ctx.close(); }

  { // never while a photo is checking: the list answers after the upload sheet has a photo in 'checking'
    const db = H.seed(ONE);
    db.files[UID + "/old.jpg"] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(2 * HOUR) };
    db.delay["storage-list"] = { ms: 8000, count: 1 };
    let seen;
    const { ctx, p, errors } = await H.open(b, Object.assign({ db, wait: 1500, before: async (c) => { seen = watchStorage(c); } }, ONE));
    db.failNext["rpc/save_progress_photo"] = { count: 1, status: 503, body: { message: "upstream unavailable" } };   // unknown outcome: it checks
    db.delay["progress_photo_sessions"] = { ms: 15000, count: 1 };                                                     // and the check is slow
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]');
    const checking = await until(async () => (await states(p)).includes("checking"), 8000);
    await until(async () => seen.listed >= 1, 12000); await sleep(1000);              // the delayed list has answered
    ok(checking && seen.lists.some((l) => l.limit === 1000 && l.offset === 0) && seen.deletes.length === 0 && !!db.files[UID + "/old.jpg"] && !(await stamp(p)),
      "reconcile: while a photo is 'checking' it removes nothing and doesn't mark the day done (" + (await states(p)).join(",") + ", " + seen.deletes.length + " deletes)");
    ok(!errors.length, "reconcile while checking: no page errors" + list(errors));
    await ctx.close(); }

  { // a Storage list that fails (failNext 'storage-list'): nothing removed, not marked done, the next load tries again
    const db = H.seed(ONE);
    db.files[UID + "/old.jpg"] = { type: "image/jpeg", body: Buffer.from("x"), created_at: ago(2 * HOUR) };
    db.failNext["storage-list"] = 1;
    const { ctx, p, errors } = await H.open(b, Object.assign({ db, wait: 3000 }, ONE));
    ok(!!db.files[UID + "/old.jpg"] && !(await stamp(p)) && db.log.some((l) => l.startsWith("POST /storage/v1/object/list/progress-photos")),
      "fake mode failNext 'storage-list': the reconcile's list fails, nothing is removed and the day isn't marked done");
    await p.reload(); await until(async () => !db.files[UID + "/old.jpg"], 8000);
    ok(!db.files[UID + "/old.jpg"] && !!(await stamp(p)), "after a failed list the next load lists again and removes the leftover");
    ok(!errors.length && (await p.isVisible(".pp-th")), "a failed list shows no error and the photos still show" + list(errors));
    await ctx.close(); }

  console.log("2. What an upload sends (F4)");
  { const { ctx, p, db, errors } = await H.open(b, Object.assign({ wait: 2200 }, ONE));
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved", 10000);
    const ups = db.uploads;
    ok(ups.length === 2 && ups.every((u) => u.cacheControl === "max-age=300"), "every upload sends cache-control max-age=300 (the photo and its thumbnail: " + ups.map((u) => u.path.slice(UID.length + 1) + " " + u.cacheControl).join(", ") + ")");
    ok(ups.every((u) => u.upsert === "false" && u.contentType === "image/jpeg" && u.path.startsWith(UID + "/")), "and x-upsert false, content-type image/jpeg, inside the account's folder");
    ok(!errors.length, "upload: no page errors" + list(errors));
    await ctx.close(); }

  console.log("3. The measurements sheet: the database's future-date guard (F5)");
  { const { ctx, p, db, errors } = await H.open(b, { path: "/profile/?open=measurements", init: INTRO, wait: 3000 });
    await p.fill("#ms-in-waist", "33.3");
    db.failNext.body_measurements = { count: 1, status: 400, body: { code: "P0001", message: "That date is in the future", details: null, hint: "measure_future_date" } };
    await p.click(".ms-save"); await until(async () => !!(await H.text(p, ".ms-sheet .pf-err")), 5000);
    ok((await H.text(p, ".ms-sheet .pf-err")) === "Pick a date up to today." && (await p.inputValue("#ms-in-waist")) === "33.3",
      "a save refused with hint measure_future_date: 'Pick a date up to today.', and the reading stays in the field");
    db.failNext.body_measurements = { count: 1, status: 500, body: { code: "XX000", message: "Simulated failure" } };
    await p.click(".ms-save"); await sleep(800);
    ok((await H.text(p, ".ms-sheet .pf-err")) === "Couldn't save just now. Nothing was saved. Try again.", "any other failure keeps its own copy ('Couldn't save just now. Nothing was saved. Try again.')");
    await p.click(".ms-save"); await until(async () => /^Saved /.test(await H.text(p, ".ms-status")), 5000);
    ok(db.tables.body_measurements.some((r) => r.kind === "waist" && r.value === 33.3), "then the same reading saves");
    ok(!errors.length, "measurements: no page errors" + list(errors));
    await ctx.close(); }

  console.log("4. Reduced motion (F11)");
  { const THREE = { path: "/progress-photos/", sessions: [[H.D60, "s1"], [H.D30, "s2"], [2, "s3"]], photos: [["s1", "front", "fig0.jpg"], ["s2", "front", "fig1.jpg"], ["s3", "front", "fig2.jpg"]] };
    const rec = () => { window.__siv = []; const o = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (a) { window.__siv.push(a && typeof a === "object" ? (a.behavior || "auto") : "auto"); return o.apply(this, arguments); };
      window.__smooth = 0; for (const n of ["scrollTo", "scrollBy"]) { const f = Element.prototype[n]; Element.prototype[n] = function (a) { if (a && a.behavior === "smooth") window.__smooth++; return f.apply(this, arguments); }; } };
    const { ctx, p, errors } = await H.open(b, Object.assign({ init: rec, wait: 2400 }, THREE));
    await p.focus("input[data-scrub]"); await p.keyboard.press("ArrowLeft"); await sleep(150); await p.keyboard.press("ArrowLeft"); await sleep(150);
    await p.click(".pp-th >> nth=2"); await sleep(200);
    const siv = await p.evaluate(() => window.__siv), smooth = await p.evaluate(() => window.__smooth);
    ok(siv.length > 0 && siv.every((x) => x !== "smooth") && smooth === 0, "reduced motion: keeping the selected thumbnail in view never scrolls smoothly (" + siv.join(",") + ")");
    ok((await p.evaluate(() => document.getAnimations().length)) === 0, "reduced motion: no animation runs on the photo page after scrubbing and picking a date");
    await p.click('[data-act="add"]'); await sleep(300);
    ok((await p.evaluate(() => document.getAnimations().length)) === 0, "reduced motion: the add sheet opens without an animation");
    ok(!errors.length, "reduced motion: no page errors" + list(errors));
    await ctx.close(); }
  { const { ctx, p, errors } = await H.open(b, { path: "/profile/?open=measurements", init: INTRO, wait: 3000 });
    const r = await p.evaluate(() => { const d = document.querySelector("dialog.ms-sheet[open]"); return d ? [getComputedStyle(d).animationName, document.getAnimations().length] : null; });
    ok(r && r[0] === "none" && r[1] === 0, "reduced motion: the measurements sheet opens without its slide-up animation (" + JSON.stringify(r) + ")");
    ok(!errors.length, "reduced motion, measurements: no page errors" + list(errors));
    await ctx.close(); }

  console.log("5. Fake project modes no other photo suite drives (F12)");
  { // photo_usage counted by the fake from the account's own files and db.limits (no usageSeq)
    const db = H.seed(Object.assign({ dbOpts: { limits: { files: 3 } } }, ONE));
    const { ctx, p, errors } = await H.open(b, Object.assign({ db }, ONE));
    const l0 = db.log.length;
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed", 8000);
    const ups = db.log.slice(l0).filter((l) => /^(POST|PUT) \/storage\/v1\/object\/progress-photos\//.test(l));
    ok(db.usageSeq === null && /^Didn’t upload\. Your photo storage is full\. Delete some photos to add new ones\.$/.test(await H.text(p, ".pp-ust")) && ups.length === 0,
      "fake mode limits (photo_usage counted from 2 files against limits.files 3): the photo is stopped before upload with 'Your photo storage is full...'");
    ok(!errors.length, "limits: no page errors" + list(errors));
    await ctx.close(); }
  { // db.member flipped back: revoked, then invited again
    const { ctx, p, db, errors } = await H.open(b, Object.assign({}, ONE));
    const shown0 = (await p.$$(".pp-th")).length;
    db.member = false; await p.reload(); await until(async () => !!(await p.$(".mb-invite")), 6000);
    const invite = !!(await p.$(".mb-invite")) && !(await p.$(".pp-th"));
    delete db.member; await p.reload(); await until(async () => (await p.$$(".pp-th")).length > 0, 6000);
    ok(shown0 === 1 && invite && (await p.$$(".pp-th")).length === 1 && !(await p.$(".mb-invite")),
      "fake mode member flipped back: revoked, the reload shows the invite screen; invited again, the next reload shows the photo");
    ok(!errors.length, "member flipped back: no page errors" + list(errors));
    await ctx.close(); }

  await b.close();
  t.done();
})().catch((e) => { console.log("  FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
