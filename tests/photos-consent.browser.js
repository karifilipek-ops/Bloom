// Browser tests: photo consent (F10, C29). On /progress-photos/ with the fake project (tests/fake-supabase.js,
// consent: false so the database's consent gate is on): the single 'Before your first photo' sheet before Take photo
// or Upload (with X6's health paragraph when health consent isn't current), what Continue writes (health_consents
// first, then photo_consents, both with BMLegal.POLICY_VERSION, no profile row and no XP), 'Not now', a version bump,
// a server consent_required on an upload (the sheet, the attempt's files removed, the upload retried), withdrawing
// photo consent (every row and file goes, the empty state), and the page's privacy copy.
//   BASE=http://localhost:8765 node tests/photos-consent.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const H = require("./photos-harness.js");
const { UID, D30, D60, sleep, text, iso } = H;
const t = H.counter(), ok = t.ok;

const HEALTH = "Your health info. Bodymath stores the weigh-ins, measurements, progress photos and habits you add so these tools can work. This is health information. Only you can see it. We never sell it or use it for ads. You can download or delete it any time in Settings.";
const PHOTOS = "Your progress photos are private to your account and stored by our database provider, Supabase. Location and camera details are removed before upload. You can delete any photo, or all of them, at any time.";
const V = H.F.POLICY_VERSION;
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
const mineFiles = (db) => Object.keys(db.files).filter((k) => k.startsWith(UID + "/"));
const mineRows = (db, tb) => db.tables[tb].filter((r) => r.user_id === UID);
const posts = (db, tb, from) => db.log.slice(from || 0).filter((l) => l.startsWith("POST /rest/v1/" + tb));
// before any page script: count every time the consent sheet opens, and spy on XP checks once BMAuth exists
const INIT = () => {
  window.__copen = 0; window.__xp = 0;
  const sm = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { if (this.classList.contains("pp-consent")) window.__copen++; return sm.apply(this, arguments); };
  document.addEventListener("bm:auth-ready", () => {
    const A = window.BMAuth; if (!A || !A.xpCheck) return;
    const x = A.xpCheck; A.xpCheck = function () { window.__xp++; return x.apply(this, arguments); };
  });
};
const sheetOpen = (p) => p.$("dialog.pp-consent[open]").then((e) => !!e);
const opens = (p) => p.evaluate(() => window.__copen);
async function toUpload(p) { await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(400); }
const file = (name) => ({ name, mimeType: "image/jpeg", buffer: H.img(name) });
async function pickAndSave(p, name, off) {
  await p.setInputFiles("input[data-files]", [file(name)]);
  await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
  await p.fill("input[name=up-date]", iso(off)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
  await p.click('[data-act="up-save"]');
}
const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
const cons = (tables) => Object.assign({ consent: false }, tables ? { tables } : {});
// a seeded db with consent rows (version v; null for none) and optional photos
function seeded(o) {
  const db = H.seed({ sessions: o.photos ? [[D60, "s0"], [D30, "s1"]] : [], photos: o.photos ? [["s0", "front", "fig0.jpg"], ["s1", "front", "exif.jpg"]] : [], dbOpts: { consent: false } });
  if (o.health) db.tables.health_consents.push({ user_id: UID, version: o.health, consented_at: "2026-01-01T00:00:00.000Z" });
  if (o.photo) db.tables.photo_consents.push({ user_id: UID, version: o.photo, consented_at: "2026-01-01T00:00:00.000Z" });
  return db;
}

// one numbered section: a crash fails that section only, and the next one still runs
const sec = async (fn) => { try { await fn(); } catch (e) { ok(false, "section crashed: " + ((e && e.message) || e).toString().split("\n")[0]); } };

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. No consent rows: one sheet with the health paragraph; Continue writes health then photo consent, nothing else");
    await sec(async () => {
      const db = seeded({});
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      const profiles0 = JSON.stringify(db.tables.profiles);
      await toUpload(p);
      const L = await p.evaluate(() => ({ v: window.BMLegal.POLICY_VERSION, age: window.BMLegal.PHOTOS_MIN_AGE, health: window.BMLegal.HEALTH_DATA_URL }));
      const titles = await p.$$eval("dialog[open] h2", (x) => x.map((e) => e.textContent.trim()));
      ok((await opens(p)) === 1 && titles.filter((x) => x === "Before your first photo").length === 1 && !(await p.$("input[data-files]")),
        "'Upload photos' with no consent rows shows exactly one sheet, 'Before your first photo', and no picker yet");
      ok((await text(p, "dialog.pp-consent .pp-chealth")) === HEALTH + " Health data policy" && (await p.getAttribute("dialog.pp-consent .pp-chealth a", "href")) === L.health,
        "the sheet starts with the health paragraph and its 'Health data policy' link (" + L.health + ")");
      ok((await text(p, "dialog.pp-consent .pp-cphotos")) === PHOTOS, "then the photo notice");
      const label = await text(p, "dialog.pp-consent .pp-cage");
      ok(label === "I'm " + L.age + " or older, and I agree to Bodymath storing my progress photos.", "the checkbox reads 'I'm <BMLegal.PHOTOS_MIN_AGE> or older, and I agree to Bodymath storing my progress photos.' (" + label + ")");
      ok(await p.$eval("dialog.pp-consent", (d) => !!d.querySelector('a[href="/privacy/#photos"]') && d.querySelector('a[href="/privacy/#photos"]').textContent === "How photos are stored"),
        "it links 'How photos are stored' to /privacy/#photos");
      ok(await p.$eval("dialog.pp-consent", (d) => { const id = d.getAttribute("aria-labelledby"); const h = id && document.getElementById(id); return !!h && d.contains(h) && h.textContent === "Before your first photo" && d.contains(document.activeElement); }),
        "the dialog is labelled by its title and focus moved into it");
      ok(await p.isDisabled('dialog.pp-consent [data-act="c-yes"]'), "Continue is disabled until the box is ticked");
      await p.check("dialog.pp-consent input[name=pp-consent-age]");
      ok(!(await p.isDisabled('dialog.pp-consent [data-act="c-yes"]')), "ticking the box enables Continue");
      await p.click('dialog.pp-consent [data-act="c-yes"]');
      await until(async () => !(await sheetOpen(p)));
      const h = mineRows(db, "health_consents"), ph = mineRows(db, "photo_consents");
      ok(h.length === 1 && ph.length === 1 && h[0].version === L.v && ph[0].version === L.v && L.v === V,
        "after Continue: one health_consents and one photo_consents row, both version BMLegal.POLICY_VERSION (" + L.v + ")");
      const hi = db.log.findIndex((l) => l.startsWith("POST /rest/v1/health_consents")), pi = db.log.findIndex((l) => l.startsWith("POST /rest/v1/photo_consents"));
      ok(hi >= 0 && pi > hi, "the health row was written before the photo row");
      ok(JSON.stringify(db.tables.profiles) === profiles0 && !db.log.some((l) => /\/rest\/v1\/profiles/.test(l) && !l.startsWith("GET")), "the profiles table is unchanged and never written");
      ok((await p.evaluate(() => window.__xp)) === 0 && !/XP/.test(await text(p, ".bm-toast")), "no XP check and no '+XP' toast");
      ok(!!(await p.$("dialog.pp-sheet[open] input[data-files]")) && !(await sheetOpen(p)), "the upload picker is open right after, with the consent sheet gone");
      await pickAndSave(p, "fig1.jpg", 9);
      ok(await until(async () => (await states(p))[0] === "saved", 10000) && (await opens(p)) === 1 && mineRows(db, "progress_photos").length === 1,
        "the photo saves with no second prompt (the sheet opened once in all)");
      await p.keyboard.press("Escape"); await sleep(300);
      await p.reload(); await sleep(2600);
      await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="upload"]'); await sleep(500);
      ok((await opens(p)) === 0 && !!(await p.$("dialog.pp-sheet[open] input[data-files]")), "after a reload no sheet: the picker opens straight away");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("1b. 'Not now' (and Escape) close the sheet without writing anything; focus returns");
    await sec(async () => {
      const db = seeded({});
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      const mark = db.log.length;
      await toUpload(p);
      await p.check("dialog.pp-consent input[name=pp-consent-age]");
      await p.click('dialog.pp-consent [data-act="c-no"]'); await sleep(300);
      ok(!(await sheetOpen(p)) && !(await p.$("input[data-files]")), "'Not now' closes the sheet and no picker opens");
      ok(!mineRows(db, "health_consents").length && !mineRows(db, "photo_consents").length && !posts(db, "health_consents", mark).length && !posts(db, "photo_consents", mark).length,
        "'Not now' writes nothing");
      ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === "upload"), "focus is back on 'Upload photos'");
      await p.click('[data-act="upload"]'); await sleep(400);
      ok((await opens(p)) === 2 && await sheetOpen(p), "asked again on the next Upload");
      await p.keyboard.press("Escape"); await sleep(300);
      ok(!(await sheetOpen(p)) && !posts(db, "photo_consents", mark).length, "Escape closes it the same way, writing nothing");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("2. Health consent current, no photo consent: the sheet without the health paragraph; Continue writes only photo_consents");
    await sec(async () => {
      const db = seeded({ health: V });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      const mark = db.log.length;
      await toUpload(p);
      ok(await sheetOpen(p) && !(await p.$("dialog.pp-consent .pp-chealth")) && !/Your health info/.test(await text(p, "dialog.pp-consent")) && (await text(p, "dialog.pp-consent .pp-cphotos")) === PHOTOS,
        "the sheet shows without the health paragraph");
      await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
      await until(async () => !(await sheetOpen(p)));
      ok(!posts(db, "health_consents", mark).length && posts(db, "photo_consents", mark).length === 1 && mineRows(db, "photo_consents")[0].version === V && mineRows(db, "health_consents").length === 1,
        "Continue writes only photo_consents (version " + V + ")");
      ok(!!(await p.$("dialog.pp-sheet[open] input[data-files]")), "then the picker opens");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("3. Rows from an older policy version: the sheet again; after Continue one row each with POLICY_VERSION");
    await sec(async () => {
      const db = seeded({ health: "old-version", photo: "old-version", photos: true });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      await toUpload(p);
      ok(await sheetOpen(p) && !!(await p.$("dialog.pp-consent .pp-chealth")), "older-version rows: the sheet shows again before the next upload, with the health paragraph");
      await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
      await until(async () => !(await sheetOpen(p)));
      const h = mineRows(db, "health_consents"), ph = mineRows(db, "photo_consents");
      ok(h.length === 1 && ph.length === 1 && h[0].version === V && ph[0].version === V, "after Continue the rows hold POLICY_VERSION, one row per account");
      await p.keyboard.press("Escape"); await sleep(300);
      await p.reload(); await sleep(2600);
      await toUpload(p);
      ok((await opens(p)) === 0 && !!(await p.$("dialog.pp-sheet[open] input[data-files]")), "after a reload no sheet");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("3b. Take photo is gated the same way");
    await sec(async () => {
      const db = seeded({});
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      await p.click('[data-act="add"]'); await sleep(200); await p.click('[data-act="camera"]'); await sleep(500);
      ok(await sheetOpen(p) && !(await p.$(".cam")), "'Take photo' with no consent rows opens the sheet, not the camera");
      await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
      ok(await until(async () => !(await sheetOpen(p)) && !!(await p.$(".cam")), 8000) && mineRows(db, "photo_consents").length === 1,
        "after Continue the camera opens");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("4. A refused upload (consent_required from the save call): the sheet, the attempt's files removed, then the retry saves");
    await sec(async () => {
      const db = seeded({ health: V, photo: V, photos: true });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      const files0 = mineFiles(db).sort().join(), n0 = mineRows(db, "progress_photos").length;
      db.tables.health_consents = [];                       // withdrawn on another device after this page loaded
      await toUpload(p);
      ok((await opens(p)) === 0, "with both rows current at load, Upload opens the picker straight away");
      const mark = db.log.length;
      await pickAndSave(p, "fig1.jpg", 9);
      ok(await until(() => sheetOpen(p)), "the save call answers consent_required and the sheet opens");
      ok(db.log.slice(mark).some((l) => l.startsWith("POST /rest/v1/rpc/save_progress_photo")) && db.log.slice(mark).filter((l) => l.startsWith("POST /storage/v1/object/progress-photos/")).length === 2,
        "(the attempt uploaded its two files and sent its save call)");
      ok(!!(await p.$("dialog.pp-consent .pp-chealth")), "the rows were read again: the sheet includes the health paragraph");
      ok(await until(async () => mineFiles(db).sort().join() === files0), "the attempt's uploaded files were removed (Storage holds only the photos saved before)");
      ok((await states(p))[0] !== "failed" && (await states(p))[0] !== "saved", "the photo is still queued, not failed");
      await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
      ok(await until(async () => (await states(p))[0] === "saved", 10000), "after Continue the upload retries by itself and saves");
      ok(mineRows(db, "progress_photos").length === n0 + 1 && mineRows(db, "health_consents")[0].version === V && db.log.slice(mark).filter((l) => l.startsWith("POST /rest/v1/rpc/save_progress_photo")).length === 2,
        "one new photo row, the health row back with POLICY_VERSION, and exactly two save calls");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("5. Withdraw photo consent: every date, photo, consent row and file goes; the empty state");
    await sec(async () => {
      const db = seeded({ health: V, photo: V, photos: true });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      ok(await p.evaluate(() => typeof window.BMPhotos.withdrawConsent === "function"), "window.BMPhotos.withdrawConsent is the reusable function (for Settings)");
      ok(mineFiles(db).length === 4 && mineRows(db, "progress_photos").length === 2, "(seeded: 2 photos, 4 files)");
      await p.click('[data-act="withdraw"]'); await sleep(300);
      ok((await text(p, "dialog.pp-sheet[open] h2")) === "Withdraw photo consent?" && (await text(p, "dialog.pp-sheet[open] .ms-note")) === "This deletes all your progress photos and can't be undone.",
        "'Withdraw photo consent' asks first: 'This deletes all your progress photos and can't be undone.'");
      await p.click('[data-act="w-yes"]');
      ok(await until(async () => !!(await p.$(".pp-empty"))), "the page shows the empty state");
      await db.idle();
      ok(!mineRows(db, "progress_photo_sessions").length && !mineRows(db, "progress_photos").length && !mineRows(db, "photo_consents").length && mineFiles(db).length === 0,
        "0 dates, 0 photos, 0 photo consent rows and 0 files under the account");
      ok(db.log.some((l) => l.startsWith("POST /rest/v1/rpc/withdraw_photo_consent")) && (db.apiLog || []).some((x) => /\/api\/photos\/wipe/.test(JSON.stringify(x))), "through rpc withdraw_photo_consent, then POST /api/photos/wipe");
      ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === "add") && !(await p.$("dialog[open]")), "the sheet closed and focus is on 'Add photos'");
      await toUpload(p);
      ok(await sheetOpen(p) && !(await p.$("dialog.pp-consent .pp-chealth")), "the next Upload asks for photo consent again (health consent stays)");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("5b. Withdraw when the wipe fails: the rows go, the paths wait in the pending-remove queue, and the next load removes them");
    await sec(async () => {
      const db = seeded({ health: V, photo: V, photos: true });
      db.failNext["/api/photos/wipe"] = 1;
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600, installOpts: { site: H.BASE } });
      const files = mineFiles(db).sort();
      await p.click('[data-act="withdraw"]'); await sleep(300); await p.click('[data-act="w-yes"]');
      ok(await until(async () => !!(await p.$(".pp-empty"))), "the empty state shows");
      const q = await p.evaluate((u) => JSON.parse(localStorage.getItem("bm.photos.pendingRemove." + u) || "[]"), UID);
      ok(!mineRows(db, "progress_photos").length && q.slice().sort().join() === files.join(), "the rows are gone and bm.photos.pendingRemove.<uid> holds every file path (" + files.length + ")");
      await p.reload(); await sleep(2800); await db.idle();
      const q2 = await p.evaluate((u) => localStorage.getItem("bm.photos.pendingRemove." + u), UID);
      ok(mineFiles(db).length === 0 && q2 === null, "the next load removes the files and clears the queue");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("5c. Withdraw refused by the database: nothing removed, the error and Try again");
    await sec(async () => {
      const db = seeded({ health: V, photo: V, photos: true });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      db.failNext["rpc/withdraw_photo_consent"] = 1;
      await p.click('[data-act="withdraw"]'); await sleep(300); await p.click('[data-act="w-yes"]'); await sleep(800);
      ok((await text(p, "dialog.pp-sheet[open] .pf-err")) === "Couldn’t withdraw your consent just now. Nothing was removed. Try again." && mineRows(db, "progress_photos").length === 2 && mineFiles(db).length === 4 && mineRows(db, "photo_consents").length === 1,
        "the sheet says nothing was removed, and nothing was");
      await p.click('[data-act="w-yes"]');
      ok(await until(async () => !!(await p.$(".pp-empty"))) && mineFiles(db).length === 0, "pressing it again withdraws");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });

    console.log("6. The page's privacy copy");
    await sec(async () => {
      const db = seeded({ health: V, photo: V, photos: true });
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600 });
      const foot = await text(p, "p.pp-foot");
      ok(!/Only you can see these/.test(await text(p, "#photos")) && foot === "Private to your account. Never used for analytics or ads. How photos are stored · Back to your profile",
        "the footer: 'Private to your account. Never used for analytics or ads. How photos are stored · Back to your profile' (no 'Only you can see these')");
      ok(await p.$eval("p.pp-foot", (e) => !!e.querySelector('a[href="/privacy/#photos"]') && !!e.querySelector('a[href="/profile/"]')), "its links go to /privacy/#photos and /profile/");
      ok(await p.isVisible("#pp-zip") && (await text(p, "#pp-zip")) === "Download all photos", "'Download all photos' is still there");
      const priv = fs.readFileSync(path.join(__dirname, "../privacy/index.html"), "utf8");
      if (!/id="photos"/.test(priv)) console.log("  note: privacy/index.html has no id=\"photos\" yet (Cross adds the section); only the href is checked");
      else ok(true, "privacy/index.html has the #photos target");
      await ctx.close();
      const m = await H.open(b, { db: seeded({}), path: "/profile/?open=measurements", wait: 3000 });
      ok(await until(async () => (await text(m.p, ".ms-foot + .ms-private")) === "Private to your account. Never used for analytics or ads."),
        "the measurements sheet says 'Private to your account. Never used for analytics or ads.' under its links");
      ok(!errors.length && !m.errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await m.ctx.close();
    });

    console.log("7. The consent read fails closed; a project without the health-consent table asks for photo consent only");
    await sec(async () => {
      const db = seeded({ health: V, photo: V });
      const before = async (ctx) => { await ctx.route(/\/rest\/v1\/photo_consents\?/, (r) => r.request().method() === "GET" ? r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}' }) : r.fallback()); };
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600, before });
      await toUpload(p);
      ok((await opens(p)) === 1 && !(await p.$("input[data-files]")), "a consent read that fails (500) still shows 'Before your first photo' before the picker: it never lets a photo go ahead unasked");
      ok(!errors.length, "7a: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });
    await sec(async () => {
      const db = seeded({});
      const before = async (ctx) => { await ctx.route(/\/rest\/v1\/health_consents/, (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"code":"PGRST205","message":"Could not find the table public.health_consents"}' })); };
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: INIT, wait: 2600, before });
      await toUpload(p);
      ok((await opens(p)) === 1 && !(await p.$("dialog.pp-consent .pp-chealth")), "no health-consent table yet: the sheet shows without the health paragraph");
      await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
      ok(await until(async () => !(await p.$("dialog.pp-consent[open]")) && !!(await p.$("input[data-files]"))) && db.tables.photo_consents.length === 1 && db.tables.health_consents.length === 0,
        "Continue writes only photo_consents and opens the picker");
      ok(!errors.length, "7b: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    });
  } catch (e) { ok(false, "suite crashed: " + (e && e.stack || e)); }
  await b.close();
  t.done();
})();
