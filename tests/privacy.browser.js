// The privacy draft's Progress photos text is true to the code (F10). Each claim is checked twice: the page says it,
// and the code that makes it true is still there. The draft lives in docs/drafts/privacy.html until Tony and legal
// sign it off (G3); /privacy/ takes it over then, and this suite follows (it reads /privacy/ once that page has the
// #photos section).
//   BASE=http://localhost:8765 node tests/privacy.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const BASE = process.env.BASE || "http://localhost:8765";
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

(async () => {
  const b = await chromium.launch();
  try {
    const live = /id="photos"/.test(read("privacy/index.html"));
    const url = live ? "/privacy/" : "/docs/drafts/privacy.html";
    console.log("Progress photos in " + url);
    const p = await (await b.newContext()).newPage();
    await p.goto(BASE + url);
    const all = (await p.textContent("body")).replace(/\s+/g, " ");
    const sec = ((await p.textContent("#photos").catch(() => "")) || "").replace(/\s+/g, " ");
    ok(sec.length > 100, "the page has a Progress photos section with id=photos");
    const photos = read("assets/js/photos.js"), sil = read("assets/js/photo-silhouette.js"), mig = read("supabase/migrations/20261220000400_progress_photos_measurements.sql");
    const age = /PHOTOS_MIN_AGE:\s*(\d+)/.exec(read("assets/js/legal.js"))[1];
    ok(sec.includes(age + " or older") , "age: the section says " + age + " or older, and legal.js has PHOTOS_MIN_AGE " + age);
    ok(/expires after 10 minutes/.test(sec) && /var TTL = 600\b/.test(photos), "links: the section says 10 minutes, and photos.js signs links for 600 s");
    ok(/served from bodymath\.io/.test(sec) && /made on your device/.test(sec) && !/https?:\/\//.test(sil.replace(/^\s*\/\/.*$/gm, "")) && fs.existsSync(path.join(ROOT, "assets/vendor/mediapipe/0.10.21/vision_bundle.mjs")),
      "outline guide: made on the device from files served by bodymath.io, and photo-silhouette.js loads only same-origin files");
    ok(!/jsDelivr|Google Cloud Storage|cdn\.jsdelivr|storage\.googleapis/.test(all), "nothing on the page still names jsDelivr or Google Cloud Storage");
    ok(/date and time/.test(sec) && /captured_at/.test(photos) && /captured_at\s+timestamptz/.test(mig), "time taken: the section says date and time, and captured_at (a timestamp) is stored");
    ok(/location and camera data/.test(sec), "metadata: the section says location and camera data are left out (the re-encode on the device, F3)");
    ok(/right away, or within 24 hours if something goes wrong/.test(sec) && /interval '24 hours'/.test(mig) && fs.existsSync(path.join(ROOT, "api/photos/sweep.mjs")),
      "deletion timing: right away or within 24 hours, and the daily sweep (photo_orphans, 24 hours) exists");
    ok(/Download all photos at the bottom of the Progress photos page/.test(sec) && /Download all photos/.test(photos) && /class="pf-note pp-foot"|pp-foot/.test(photos),
      "export: the section names Download all photos at the bottom of the page, where photos.js puts it");
    ok(/Withdraw photo consent, at the bottom of the Progress photos page/.test(all) && !/Settings &gt; Withdraw photo consent|Settings > Withdraw photo consent/.test(all) && /data-act="withdraw"/.test(photos),
      "withdraw: the page names the photos-page button (not a Settings entry), which photos.js draws");
    ok(/only look at your photos if you ask us to help with a problem/.test(sec), "staff access: the D18 sentence");
    const members = read("assets/js/members.js");
    ok(/One photo or date: open the photo, tap ··· then Delete\. Photo files are removed from storage right away, or within 24 hours if something goes wrong\./.test(all) && /data-act="m-del-photo"|m-del-photo/.test(photos),
      "deleting one photo or date: the page says how (··· then Delete) and the timing, and photos.js has that menu item");
    ok(/Delete my account also deletes all your measurements and progress photos\./.test(all), "deleting everything: the page says Delete my account also deletes measurements and progress photos");
    ok(/members screen still has Delete my account and data\./.test(all) && /acct-delete/.test(members) && /Delete my account and data/.test(members),
      "not in the members beta: the page names the invite screen's Delete my account and data, which members.js draws");
  } catch (e) { ok(false, "suite crashed: " + ((e && e.stack) || e)); }
  await b.close();
  NN.report(ok);
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail || !pass ? 1 : 0);
})();
