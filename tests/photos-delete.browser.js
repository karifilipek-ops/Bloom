// Browser tests: removing photo files never silently drops a failure (F8). On /progress-photos/ with the fake project
// (tests/fake-supabase.js): a Storage remove is tried up to 3 times (after 1 s, then 3 s) while the 'Deleted.' toast
// shows at once; what still can't be removed waits in localStorage bm.photos.pendingRemove.<uid>, and the next load
// removes it (with the same retries) and clears only what Storage confirmed. A mask whose row update fails is removed.
//   BASE=http://localhost:8785 node tests/photos-delete.browser.js
"use strict";
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const { UID, D30, sleep, text } = H;
const t = H.counter(), ok = t.ok;
const until = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(step); } return false; };

const KEY = "bm.photos.pendingRemove." + UID;
const DEL = "DELETE /storage/v1/object/progress-photos";
const queue = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
const deletes = (db, from) => db.log.slice(from).filter((l) => l.startsWith(DEL)).length;
const SEED = { path: "/progress-photos/", sessions: [[D30, "s1"]], photos: [["s1", "front", "fig0.jpg"], ["s1", "side", "fig1.jpg"]] };
async function deleteFront(p) {
  await p.click('[data-act="angle"][data-v="front"]'); await sleep(200);
  await p.click('[data-act="menu"]'); await sleep(200);
  await p.click('[data-act="m-del-photo"]'); await sleep(200);
  await p.click('[data-act="del-yes"]');
}
async function toastWithin(p, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await text(p, ".bm-toast")) === "Deleted.") return Date.now() - t0; await sleep(50); }
  return -1;
}

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. Delete while Storage fails 3 times: the toast at once, 3 tries, then the queue; the next load empties it");
    {
      const { ctx, p, db, errors } = await H.open(b, SEED);
      const front = db.tables.progress_photos.find((x) => x.angle === "front"), paths = [front.path, front.thumb_path];
      await db.idle(); const mark = db.log.length;
      db.failNext["storage-delete"] = 3;
      await deleteFront(p);
      const took = await toastWithin(p, 1500);
      ok(took >= 0 && took < 900, "the toast says 'Deleted.' right away, before any retry (" + took + " ms)");
      await sleep(700);
      ok(deletes(db, mark) === 1 && (await queue(p)) === null, "after the first failed remove, nothing is queued yet: a retry is on its way");
      await sleep(5000); await db.idle();
      const q = await queue(p);
      ok(deletes(db, mark) === 3, "exactly 3 remove attempts were made (" + deletes(db, mark) + ")");
      ok(Array.isArray(q) && q.length === 2 && paths.every((x) => q.includes(x)), "bm.photos.pendingRemove.<uid> holds exactly that photo's two paths (" + JSON.stringify(q) + ")");
      ok(paths.every((x) => db.files[x]), "(the files are still in Storage meanwhile)");
      const before = db.log.length;
      await p.reload(); await sleep(2500); await db.idle();
      ok((await queue(p)) === null && paths.every((x) => !db.files[x]), "the next load removes them and clears the queue");
      ok(deletes(db, before) === 1 && db.files[db.tables.progress_photos.find((x) => x.angle === "side").path], "with one remove call, and the side photo's files stay");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("1c. Deleting a whole date while Storage fails 3 times: every file of the date is queued, none dropped");
    {
      const { ctx, p, db, errors } = await H.open(b, SEED);
      const all = db.tables.progress_photos.flatMap((x) => [x.path, x.thumb_path]);
      await db.idle(); const mark = db.log.length;
      db.failNext["storage-delete"] = 3;
      await p.click('[data-act="menu"]'); await sleep(200);
      await p.click('[data-act="m-del-session"]'); await sleep(200);
      await p.click('[data-act="del-yes"]');
      ok((await toastWithin(p, 1500)) >= 0, "whole date: the toast says 'Deleted.'");
      await until(async () => { const x = await queue(p); return Array.isArray(x) && x.length >= all.length; }, 15000); await db.idle();
      const q = await queue(p);
      ok(deletes(db, mark) === 3 && Array.isArray(q) && q.length === all.length && all.every((x) => q.includes(x)) && db.tables.progress_photos.length === 0,
        "whole date: 3 remove attempts, then all " + all.length + " paths of the date are queued (" + deletes(db, mark) + " tries, " + JSON.stringify(q) + ")");
      await p.reload(); await sleep(2500); await db.idle();
      ok((await queue(p)) === null && all.every((x) => !db.files[x]), "whole date: the next load removes them and clears the queue");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("1b. Leaving the page while a remove is still being retried queues its paths");
    {
      const { ctx, p, db, errors } = await H.open(b, SEED);
      const front = db.tables.progress_photos.find((x) => x.angle === "front"), paths = [front.path, front.thumb_path];
      await db.idle();
      db.failNext["storage-delete"] = 100;
      await deleteFront(p);
      await toastWithin(p, 1500); await sleep(300);
      await p.reload(); await sleep(1500);
      const q = await queue(p);
      ok(Array.isArray(q) && q.length === 2 && paths.every((x) => q.includes(x)), "a reload before the retries finished: both paths are in the queue (" + JSON.stringify(q) + ")");
      db.failNext["storage-delete"] = 0;
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("2. Delete while Storage fails twice, then works: the third try removes the files, nothing is queued");
    {
      const { ctx, p, db, errors } = await H.open(b, SEED);
      const front = db.tables.progress_photos.find((x) => x.angle === "front"), paths = [front.path, front.thumb_path];
      await db.idle(); const mark = db.log.length;
      db.failNext["storage-delete"] = 2;
      await deleteFront(p);
      ok((await toastWithin(p, 1500)) >= 0, "the toast says 'Deleted.'");
      await sleep(5500); await db.idle();
      ok(deletes(db, mark) === 3 && paths.every((x) => !db.files[x]), "3 attempts; the third removed both files (" + deletes(db, mark) + " attempts)");
      ok((await queue(p)) === null, "the queue stays empty");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("3. The next load's flush retries too, and keeps what Storage didn't confirm");
    {
      const db = H.seed(SEED);
      const loose = [UID + "/old1.jpg", UID + "/old1_t.jpg"];
      loose.forEach((k) => { db.files[k] = { type: "image/jpeg", body: H.img("fig2.jpg") }; });
      // the flush fails 3 times: the queue is kept whole
      db.failNext["storage-delete"] = 3;
      const { ctx, p, errors } = await H.open(b, Object.assign({ db, wait: 0, init: `(() => { if (!sessionStorage.getItem("q1")) { sessionStorage.setItem("q1", "1"); localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(loose))}); localStorage.setItem("bm.photos.reconciled.${UID}", String(Date.now())); } })()` }, SEED));
      await sleep(6500); await db.idle();
      const q = await queue(p);
      ok(deletes(db, 0) === 3 && Array.isArray(q) && q.length === 2 && loose.every((x) => q.includes(x) && db.files[x]), "a flush that fails 3 times tries 3 times and keeps both paths (" + deletes(db, 0) + " tries, " + JSON.stringify(q) + ")");
      // the next load: fails once, then works
      db.failNext["storage-delete"] = 1;
      const mark = db.log.length;
      await p.reload(); await sleep(3500); await db.idle();
      ok(deletes(db, mark) === 2 && (await queue(p)) === null && loose.every((x) => !db.files[x]), "the next load's flush retries after 1 s, removes them and clears the queue (" + deletes(db, mark) + " tries)");
      // a path queued while a flush is running stays for the next one
      const keep = UID + "/later.jpg";
      db.files[keep] = { type: "image/jpeg", body: H.img("fig2.jpg") };
      await p.evaluate(([k, a]) => localStorage.setItem(k, JSON.stringify(a)), [KEY, [loose[0]]]);
      db.delay["storage-delete"] = { ms: 1200, count: 1 };
      const m2 = db.log.length;
      await p.reload(); await sleep(500);
      await p.evaluate(([k, x]) => { const l = JSON.parse(localStorage.getItem(k) || "[]"); l.push(x); localStorage.setItem(k, JSON.stringify(l)); }, [KEY, keep]);
      await sleep(2500); await db.idle();
      ok(JSON.stringify(await queue(p)) === JSON.stringify([keep]) && db.files[keep] && deletes(db, m2) >= 1, "a path added to the queue while a flush runs is kept for the next load (" + JSON.stringify(await queue(p)) + ")");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("4. Replace: the replaced photo's old files go through the same retries");
    {
      const { ctx, p, db, errors } = await H.open(b, SEED);
      await db.idle();
      const front = Object.assign({}, db.tables.progress_photos.find((x) => x.angle === "front")), old = [front.path, front.thumb_path];
      await p.click('[data-act="angle"][data-v="front"]'); await sleep(200);
      await p.click('[data-act="menu"]'); await sleep(200); await p.click('[data-act="m-replace"]'); await sleep(200); await p.click('[data-act="rep-upload"]'); await sleep(200);
      await p.setInputFiles("input[data-files]", [{ name: "r.jpg", mimeType: "image/jpeg", buffer: H.img("fig2.jpg") }]);
      await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
      db.failNext["storage-delete"] = 3;
      const mark = db.log.length;
      await p.click('[data-act="up-save"]');
      await p.waitForFunction(() => [...document.querySelectorAll(".pp-ui")].every((li) => li.classList.contains("saved")), null, { timeout: 8000 });
      const now = db.tables.progress_photos.find((x) => x.angle === "front");
      await sleep(5000); await db.idle();
      const q = await queue(p);
      ok(now.path !== front.path && deletes(db, mark) === 3, "the photo was replaced; removing its old files was tried 3 times (" + deletes(db, mark) + ")");
      ok(Array.isArray(q) && q.length === 2 && old.every((x) => q.includes(x)), "then exactly the two old paths are queued (" + JSON.stringify(q) + ")");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("5. A mask whose row update fails is removed again");
    {
      const db = H.seed(SEED);
      const { ctx, p, errors } = await H.open(b, Object.assign({ db }, SEED));
      await ctx.route("**/assets/js/photo-camera.js", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BMCamera = { open: function (o) { window.__cam = o; } };" }));
      await ctx.route("**/assets/js/photo-silhouette.js", (r) => r.fulfill({ contentType: "application/javascript", body: "" }));
      await p.click('[data-act="add"]'); await sleep(300); await p.click('[data-act="camera"]'); await sleep(800);
      ok(await p.evaluate(() => !!(window.__cam && window.__cam.saveMask)), "(the camera stub got the page's saveMask)");
      await db.idle(); const mark = db.log.length;
      db.failNext.progress_photos = 1;
      const r = await p.evaluate(() => window.__cam.previous("front").then((prev) => window.__cam.saveMask(prev.photo, new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" })).then(() => "saved", () => "failed")));
      await sleep(600); await db.idle();
      const up = db.log.slice(mark).filter((l) => /^POST \/storage\/v1\/object\/progress-photos\/.*_m\.png/.test(l)).length;
      const masks = Object.keys(db.files).filter((k) => /_m\.png$/.test(k));
      ok(r === "failed" && up === 1 && masks.length === 0 && deletes(db, mark) === 1, "the update failed: the mask it had just uploaded is removed (" + r + ", " + up + " upload, " + masks.length + " left, " + deletes(db, mark) + " remove)");
      ok(db.tables.progress_photos.every((x) => !x.mask_path), "no row names a mask");
      // and when the update works, the mask stays and is named by the row
      const r2 = await p.evaluate(() => window.__cam.previous("front").then((prev) => window.__cam.saveMask(prev.photo, new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" })).then(() => "saved", () => "failed")));
      await db.idle();
      const row = db.tables.progress_photos.find((x) => x.angle === "front");
      ok(r2 === "saved" && row.mask_path && db.files[row.mask_path], "when the update works the mask stays and the row names it");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("5b. A mask whose row update fails, while Storage also fails to remove it: retried, then queued");
    {
      const db = H.seed(SEED);
      const { ctx, p, errors } = await H.open(b, Object.assign({ db }, SEED));
      await ctx.route("**/assets/js/photo-camera.js", (r) => r.fulfill({ contentType: "application/javascript", body: "window.BMCamera = { open: function (o) { window.__cam = o; } };" }));
      await ctx.route("**/assets/js/photo-silhouette.js", (r) => r.fulfill({ contentType: "application/javascript", body: "" }));
      await p.click('[data-act="add"]'); await sleep(300); await p.click('[data-act="camera"]'); await sleep(800);
      await db.idle(); const mark = db.log.length;
      db.failNext.progress_photos = 1; db.failNext["storage-delete"] = 3;
      const r = await p.evaluate(() => window.__cam.previous("front").then((prev) => window.__cam.saveMask(prev.photo, new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" })).then(() => "saved", () => "failed")));
      await until(async () => { const x = await queue(p); return Array.isArray(x) && x.length >= 1; }, 15000); await db.idle();
      const masks = Object.keys(db.files).filter((k) => /_m\.png$/.test(k)), q = await queue(p);
      ok(r === "failed" && masks.length === 1 && deletes(db, mark) === 3 && JSON.stringify(q) === JSON.stringify(masks),
        "mask: removing the unnamed mask was tried 3 times, then its path is queued (" + deletes(db, mark) + " tries, " + JSON.stringify(q) + ")");
      await p.reload(); await sleep(2500); await db.idle();
      ok((await queue(p)) === null && !Object.keys(db.files).some((k) => /_m\.png$/.test(k)), "mask: the next load removes it and clears the queue");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("6. The account-delete sheet lists exactly the enabled categories (one builder, BMMembers.deleteWarning)");
    {
      const { ctx, p, errors } = await H.open(b, SEED);
      const sheetText = (photos) => p.evaluate((ph) => {
        const A = Object.create(window.BMAuth); if (ph === false) Object.defineProperty(A, "photos", { value: false });
        return window.BMMembers.openDelete(A).then((sh) => { const t = sh.el.querySelector(".mb-body").textContent.replace(/\s+/g, " ").trim(); sh.el.close(); sh.el.remove(); return t; });
      }, photos);
      const on = await sheetText(true), off = await sheetText(false);
      ok(/, body measurements, progress photos(,| and) /.test(on) && /^This permanently deletes your account and everything in it: saved results, weigh-ins with their notes and tags, your goals, /.test(on), "with Photos on the delete sheet lists 'body measurements' and 'progress photos' after the goals (" + on + ")");
      ok(!/measurements|photos/.test(off) && /your name and character\. It can.t be undone\.$/.test(off), "with Photos off the delete sheet names neither (" + off + ")");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }
  } catch (e) { ok(false, "suite crashed: " + (e && e.stack || e)); }
  await b.close();
  t.done();
})();
