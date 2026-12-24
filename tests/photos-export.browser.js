// Browser tests: 'Download all photos' on /progress-photos/ (F8, D26). With the fake project (tests/fake-supabase.js)
// it builds one zip of every full photo (assets/js/zip-store.js), fetched one at a time through fresh signed links
// (at most 100 paths per signing call), shows its progress in a role=status line, and starts one download named
// bodymath-progress-photos-<today>.zip. The zip is read back in node (tests/lib/zip-read.js: central directory, local
// headers, CRC32) and each entry compared with the stored file. A failure says so and the button works again.
//   BASE=http://localhost:8785 node tests/photos-export.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs");
const H = require("./photos-harness.js");
const { readZip } = require("./lib/zip-read.js");
const { UID, sleep, text, iso } = H;
const t = H.counter(), ok = t.ok;
const NAME = /^progress-\d{4}-\d{2}-\d{2}-(front|side|back)\.jpg$/;
const FIX = ["exif.jpg", "fig0.jpg", "fig1.jpg", "fig2.jpg"];

// n dates x 3 angles; every full photo's bytes are made unique (a marker after the JPEG end), thumbnails stay plain
function seeded(n) {
  const sessions = [], photos = [];
  for (let i = 0; i < n; i++) { const id = "s" + i; sessions.push([10 + i * 3, id]); ["front", "side", "back"].forEach((a) => photos.push([id, a, FIX[(i + photos.length) % 4]])); }
  const db = H.seed({ sessions, photos });
  db.tables.progress_photos.forEach((p, i) => { db.files[p.path] = { type: "image/jpeg", body: Buffer.concat([db.files[p.path].body, Buffer.from("#" + i + ":" + p.path)]) }; });
  // a mask on one photo: never exported
  const p0 = db.tables.progress_photos[0]; p0.mask_path = UID + "/" + p0.session_id + "_front_m.png"; db.files[p0.mask_path] = { type: "image/png", body: Buffer.from("mask") };
  return db;
}
const today = () => iso(0);

// In-app browsers (Instagram, TikTok) ignore a[download] on a blob. INAPP_INIT fakes one: it records every anchor click
// that would download (a[download]), and, by mode, removes navigator.share ("none"), or stubs it to resolve ("ok") or
// reject with an AbortError ("abort"), recording each file it was given.
const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0 (iPhone14,5; iOS 17_0)";
const IN_APP_LINE = "Open this page in Safari or Chrome to download.";
const INAPP_INIT = (mode) => `(() => {
  window.__aclicks = []; window.__shared = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute("download")) window.__aclicks.push(this.download); return click.apply(this, arguments); };
  try { delete Navigator.prototype.share; delete Navigator.prototype.canShare; } catch (e) {}
  if (${JSON.stringify(mode)} === "none") return;
  Navigator.prototype.canShare = function (d) { return !!(d && d.files && d.files.length); };
  Navigator.prototype.share = function (d) {
    window.__shared.push((d && d.files || []).map((f) => ({ name: f.name, type: f.type, size: f.size })));
    return ${JSON.stringify(mode)} === "abort" ? Promise.reject(new DOMException("Share canceled", "AbortError")) : Promise.resolve();
  };
})()`;
// what the page sends to the signing endpoint, and every status-line text it shows
function watch(p) {
  const signs = [];
  p.on("request", (r) => { if (r.method() === "POST" && /\/storage\/v1\/object\/sign\/progress-photos$/.test(new URL(r.url()).pathname)) { try { signs.push(JSON.parse(r.postData() || "{}").paths || []); } catch (e) { signs.push(null); } } });
  return signs;
}
const STATUS = `(() => { window.__st = []; new MutationObserver(() => { const e = document.querySelector(".pp-zipst"); const v = e && e.textContent; if (v && window.__st[window.__st.length - 1] !== v) window.__st.push(v); }).observe(document, { subtree: true, childList: true, characterData: true }); })()`;

async function check(b, n, label) {
  const db = seeded(n);
  db.delay["storage-download"] = 40;   // a little slower, so the progress line can be seen
  const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: STATUS, wait: 2600 });
  const signs = watch(p);
  const btn = p.locator(".pp-foot [data-act=zip]");
  const box = await btn.boundingBox().catch(() => null);
  ok((await btn.count()) === 1 && (await btn.evaluate((e) => e.tagName)) === "BUTTON" && (await btn.textContent()).trim() === "Download all photos", label + ": the footer has a 'Download all photos' button");
  ok(box && box.height >= 48, label + ": its target is at least 48px tall (" + (box ? Math.round(box.height) : 0) + "px)");
  ok((await p.getAttribute(".pp-zipst", "role")) === "status", label + ": the progress line is role=status");
  const fulls = db.tables.progress_photos.map((x) => x.path);
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), btn.click()]);
  const file = await dl.path();
  const zip = fs.readFileSync(file);
  let entries = [], err = "";
  try { entries = readZip(zip); } catch (e) { err = e.message; }
  ok(dl.suggestedFilename() === "bodymath-progress-photos-" + today() + ".zip", label + ": one download named bodymath-progress-photos-<today>.zip (" + dl.suggestedFilename() + ")");
  ok(!err && entries.length === n * 3, label + ": the zip's central directory lists " + n * 3 + " entries, every local header and CRC32 agreeing (" + entries.length + (err ? ", " + err : "") + ")");
  ok(entries.every((e) => NAME.test(e.name)), label + ": every entry is named progress-YYYY-MM-DD-<front|side|back>.jpg");
  // each entry's bytes are the stored file of the photo with that date and angle
  const byName = {};
  db.tables.progress_photos.forEach((ph) => { const s = db.tables.progress_photo_sessions.find((x) => x.id === ph.session_id); byName["progress-" + s.taken_on + "-" + ph.angle + ".jpg"] = ph.path; });
  ok(entries.length > 0 && entries.every((e) => byName[e.name] && Buffer.compare(e.data, db.files[byName[e.name]].body) === 0), label + ": each entry's bytes equal the stored full photo for that date and angle");
  ok(new Set(entries.map((e) => e.name)).size === entries.length && entries.every((e, i) => !i || e.name.slice(9, 19) >= entries[i - 1].name.slice(9, 19)), label + ": names are unique and in date order (oldest first)");
  const signed = signs.flat();
  ok(signs.length > 0 && signs.every((s) => Array.isArray(s) && s.length <= 100), label + ": every createSignedUrls call has at most 100 paths (" + signs.map((s) => s && s.length).join(", ") + ")");
  ok(fulls.every((x) => signed.includes(x)), label + ": all full photos were signed");
  const dlFetches = db.log.filter((l) => /^GET \/storage\/v1\/object\/sign\/progress-photos\//.test(l));
  ok(!dlFetches.some((l) => /_m\.png/.test(l)) && !entries.some((e) => /png/.test(e.name)), label + ": the outline mask isn't fetched or exported");
  const st = await p.evaluate(() => window.__st);
  ok(st.some((x) => /^Preparing \d+ of \d+…$/.test(x)) && st.includes("Preparing " + n * 3 + " of " + n * 3 + "…"), label + ": the status line showed 'Preparing <i> of " + n * 3 + "…' (" + st.slice(0, 2).concat(st.slice(-2)).join(" | ") + ")");
  ok((await text(p, ".pp-zipst")) === "Your zip with " + n * 3 + " photos is ready.", label + ": then 'Your zip with " + n * 3 + " photos is ready.'");
  ok(!errors.length, label + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
  await ctx.close();
}

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. 4 dates x 3 angles: one zip of the 12 full photos");
    await check(b, 4, "12 photos");

    console.log("2. 37 dates x 3 angles: 111 photos, signed in batches of at most 100");
    await check(b, 37, "111 photos");

    console.log("3. A photo that fails twice (the first try and its retry): an error line, the button works again, and the next try downloads");
    {
      const db = seeded(2);
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", wait: 2600 });
      db.failNext["storage-download"] = { skip: 2, fail: 2 };
      let downloads = 0; p.on("download", () => downloads++);
      await p.click(".pp-foot [data-act=zip]"); await sleep(2500);
      const errText = await text(p, ".pp-zipbox .pf-err");
      ok(errText === "Couldn’t prepare your photos. Check your connection and try again." && downloads === 0, "the third photo's fetch fails, and fails again on a fresh link: '" + errText + "', no download");
      ok((await p.getAttribute(".pp-zipbox .pf-err", "role")) === "alert" && (await p.getAttribute(".pp-foot [data-act=zip]", "aria-disabled")) === null, "the error line is role=alert and the button is usable again");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), p.click(".pp-foot [data-act=zip]")]);
      const entries = readZip(fs.readFileSync(await dl.path()));
      ok(entries.length === 6 && (await p.locator(".pp-zipbox .pf-err").count()) === 0, "trying again downloads all 6 and the error line goes");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("3b. A photo that fails once is fetched again on a fresh link: the export still completes");
    {
      const db = seeded(2);
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", wait: 2600 });
      db.failNext["storage-download"] = { skip: 2, fail: 1 };
      const signs0 = db.log.filter((l) => /^POST .*\/object\/sign\//.test(l)).length;
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), p.click(".pp-foot [data-act=zip]")]);
      const entries = readZip(fs.readFileSync(await dl.path()));
      const signs = db.log.filter((l) => /^POST .*\/object\/sign\//.test(l)).length - signs0;
      ok(entries.length === 6 && (await p.locator(".pp-zipbox .pf-err").count()) === 0 && signs >= 2, "one failed download is retried on a freshly signed link: all 6 photos in the zip, no error (" + entries.length + " entries, " + signs + " signing calls)");
      ok(!errors.length, "3b: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("4. A signing failure fails the same way; with no photos there's no button");
    {
      const db = seeded(1);
      const { ctx, p } = await H.open(b, { db, path: "/progress-photos/", wait: 2600 });
      db.failNext["storage-sign"] = 1;
      let downloads = 0; p.on("download", () => downloads++);
      await p.click(".pp-foot [data-act=zip]"); await sleep(1500);
      ok((await text(p, ".pp-zipbox .pf-err")) === "Couldn’t prepare your photos. Check your connection and try again." && downloads === 0, "a refused signing call: the error line, no download");
      await ctx.close();
      const z = await H.open(b, { db: seeded(1), path: "/progress-photos/#pp-zip", wait: 3000 });
      ok(await z.p.evaluate(() => document.activeElement && document.activeElement.id === "pp-zip" && document.activeElement.textContent === "Download all photos"), "/progress-photos/#pp-zip (the Settings link) lands on the 'Download all photos' button, focused");
      await z.ctx.close();
      const e = await H.open(b, { path: "/progress-photos/", wait: 2600 });
      ok((await e.p.locator("[data-act=zip]").count()) === 0, "no photos: no 'Download all photos' button");
      await e.ctx.close();
    }
    console.log("5. In an in-app browser (Instagram): the zip is shared, or the page says to open it in Safari or Chrome");
    for (const mode of ["none", "ok", "abort"]) {
      const label = { none: "Instagram, no navigator.share", ok: "Instagram, share resolves", abort: "Instagram, share cancelled (AbortError)" }[mode];
      const db = seeded(2);
      const { ctx, p, errors } = await H.open(b, { db, path: "/progress-photos/", init: STATUS + ";" + INAPP_INIT(mode), wait: 2600, ctxOpts: { userAgent: IG_UA } });
      let downloads = 0; p.on("download", () => downloads++);
      await p.click(".pp-foot [data-act=zip]");
      await H.sleep(2500);
      const st = await p.evaluate(() => window.__st), line = await text(p, ".pp-zipst");
      const shared = await p.evaluate(() => window.__shared), clicks = await p.evaluate(() => window.__aclicks);
      ok(!downloads && !clicks.length, label + ": no a[download] click and no download (" + clicks.length + " clicks, " + downloads + " downloads)");
      if (mode === "none") {
        ok(line === IN_APP_LINE, label + ": the status line says '" + IN_APP_LINE + "' (" + line + ")");
        ok(!st.some((x) => /is ready/.test(x)), label + ": the status line never says the zip is ready (" + st.slice(-2).join(" | ") + ")");
      }
      if (mode === "ok") {
        const f = shared[0] && shared[0][0];
        ok(shared.length === 1 && shared[0].length === 1 && f.name === "bodymath-progress-photos-" + today() + ".zip" && f.type === "application/zip" && f.size > 0,
          label + ": navigator.share is called once with one file, bodymath-progress-photos-<today>.zip, application/zip (" + JSON.stringify(shared) + ")");
        ok(line !== IN_APP_LINE && !(await p.locator(".pp-zipbox .pf-err").count()), label + ": no fallback line and no error after a share that went through (" + line + ")");
      }
      if (mode === "abort") {
        ok(shared.length === 1, label + ": navigator.share was called (" + shared.length + ")");
        ok(!st.some((x) => /is ready/.test(x)) && line !== IN_APP_LINE, label + ": the status line never says the zip is ready, nor the fallback line (" + (line || "empty") + ")");
      }
      ok((await p.getAttribute(".pp-foot [data-act=zip]", "aria-disabled")) === null, label + ": the button is usable again");
      ok(!errors.length, label + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }
  } catch (e) { ok(false, "suite crashed: " + (e && e.stack || e)); }
  await b.close();
  t.done();
})();
