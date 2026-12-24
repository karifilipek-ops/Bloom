// The photo page's usage line (F5): shown once any per-account limit is 80% used, naming the closest limit; hidden
// below that. Dates and files come from the loaded rows; photo_usage (asked before an upload) adds bytes.
//   BASE=http://localhost:8765 node tests/photos-usage.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;
const GB = 1073741824, LIM = { sessions: 1100, files: 10000, bytes: 5 * GB };
const many = (n) => {
  const sessions = [], photos = [];
  for (let i = 0; i < n; i++) { sessions.push([i + 1, "s" + i]); photos.push(["s" + i, "front", "fig0.jpg"]); }
  return { sessions, photos };
};
const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(100); } return !!(await f()); };
const line = (p) => p.$eval(".pp-usage", (e) => e.textContent.trim()).catch(() => null);

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. From the loaded rows");
    { const { ctx, p } = await H.open(b, Object.assign({ path: "/progress-photos/", wait: 4000 }, many(20)));
      ok((await line(p)) === null, "20 dates: no usage line (well under every limit)");
      await ctx.close(); }
    { const { ctx, p, errors } = await H.open(b, Object.assign({ path: "/progress-photos/", wait: 6000, weights: false }, many(900)));
      ok((await line(p)) === "You\u2019re using 900 of 1,100 photo dates.", "900 of 1,100 dates (82%): 'You\u2019re using 900 of 1,100 photo dates.' (" + (await line(p)) + ")");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close(); }

    const usageReqs = (db) => db.log.filter((l) => /rpc\/photo_usage/.test(l)).length;
    console.log("2. From photo_usage, asked once on load (bytes are known only to the server)");
    for (const [label, u, want] of [
      ["files at 85%, dates at 50%", { sessions: 550, files: 8500, bytes: 1 * GB }, "You\u2019re using 8,500 of 10,000 photo files."],
      ["storage at 82%", { sessions: 300, files: 2000, bytes: 4.1 * GB }, "You\u2019re using 4.1 GB of 5 GB of photo storage."],
      ["dates at 82% and files at 91%: the closer one", { sessions: 900, files: 9100, bytes: 1 * GB }, "You\u2019re using 9,100 of 10,000 photo files."],
      ["dates at 95% and files at 85%: the closer one", { sessions: 1045, files: 8500, bytes: 1 * GB }, "You\u2019re using 1,045 of 1,100 photo dates."],
      ["storage at 92% and files at 85%: the closer one", { sessions: 300, files: 8500, bytes: 4.6 * GB }, "You\u2019re using 4.6 GB of 5 GB of photo storage."],
    ]) {
      const db = H.seed(Object.assign({}, many(2), { dbOpts: { usageSeq: [Object.assign({ limits: LIM }, u)] } }));
      const { ctx, p } = await H.open(b, { db, path: "/progress-photos/", wait: 0 });
      const got = await until(async () => (await line(p)) === want, 8000);
      ok(got, label + ": on load, with no upload: '" + want + "' (" + (await line(p)) + ")");
      ok(usageReqs(db) === 1, label + ": photo_usage was asked exactly once [" + usageReqs(db) + "]");
      await ctx.close();
    }

    console.log("3. After an upload, the newer photo_usage answer replaces the one from load");
    { const db = H.seed(Object.assign({}, many(2), { dbOpts: { usageSeq: [{ limits: LIM, sessions: 2, files: 4, bytes: 1 * GB }, { limits: LIM, sessions: 300, files: 2000, bytes: 4.3 * GB }] } }));
      const { ctx, p } = await H.open(b, { db, path: "/progress-photos/", wait: 0 });
      await until(async () => usageReqs(db) === 1, 8000); await until(async () => !!(await p.$(".pp-foot")), 8000);
      ok((await line(p)) === null && usageReqs(db) === 1, "upload: storage at 20% on load: no line [" + usageReqs(db) + " request]");
      await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="upload"]'); await sleep(300);
      await p.setInputFiles("input[data-files]", [H.FIX + "/fig1.jpg"]);
      await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
      await p.fill("input[name=up-date]", H.iso(40)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
      await p.click('[data-act="up-save"]');
      await p.waitForFunction(() => [...document.querySelectorAll(".pp-ui")].every((li) => /saved|failed/.test(li.className)), null, { timeout: 10000 }).catch(() => {});
      for (let i = 0; i < 3 && (await p.$("dialog[open]")); i++) { await p.keyboard.press("Escape"); await sleep(250); }
      const want = "You\u2019re using 4.3 GB of 5 GB of photo storage.";
      ok(await until(async () => (await line(p)) === want, 5000), "upload: storage at 86% when the upload asks: '" + want + "' (" + (await line(p)) + ")");
      await ctx.close(); }

    console.log("4. Signed out");
    { const db = H.seed(Object.assign({}, many(2), { dbOpts: { usageSeq: [{ limits: LIM, sessions: 300, files: 2000, bytes: 4.6 * GB }] } }));
      const { ctx, p } = await H.open(b, { db, path: "/progress-photos/", wait: 3000, signedOut: true });
      ok(usageReqs(db) === 0 && (await line(p)) === null, "signed out: no photo_usage request and no usage line [" + usageReqs(db) + "]");
      await ctx.close(); }
  } catch (e) { ok(false, "suite crashed: " + ((e && e.stack) || e)); }
  await b.close();
  t.done();
})();
