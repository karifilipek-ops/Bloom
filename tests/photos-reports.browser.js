// The photo page's error reports (X4: window.BMReport to /api/monitor/report): one report per failure the visitor
// sees. A failed upload sends exactly one 'photo_upload' (stage storage|save|timeout|upload, with status and code);
// a failed delete sends exactly one 'photo_delete'; a save that works and a Stop send none.
// window.BMReport is a recording stub put in place before any page script runs.
//   BASE=http://localhost:8765 node tests/photos-reports.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;
const PHOTOS = { path: "/progress-photos/", sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] };

function stub() {
  const calls = [];
  Object.defineProperty(window, "__reports", { value: calls });
  Object.defineProperty(window, "BMReport", { configurable: false, get: () => function (kind, detail) { calls.push({ kind, detail }); }, set: () => {} });
}
const reports = (p, kind) => p.evaluate((k) => window.__reports.filter((r) => !k || r.kind === k), kind);
async function page(b, db) {
  return H.open(b, Object.assign({}, PHOTOS, { db, init: stub, wait: 2600, before: async (ctx) => { await ctx.route("**/api/monitor/**", (q) => q.fulfill({ status: 204, body: "" })); } }));
}
async function upload(p, off) {
  await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="upload"]'); await sleep(300);
  await p.setInputFiles("input[data-files]", [H.FIX + "/fig1.jpg"]);
  await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
  await p.fill("input[name=up-date]", H.iso(off)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
  await p.click('[data-act="up-save"]');
  await p.waitForFunction(() => [...document.querySelectorAll(".pp-ui")].every((li) => /saved|failed/.test(li.className)), null, { timeout: 12000 }).catch(() => {});
  await sleep(300);
}

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. Uploads");
    { const db = H.seed(PHOTOS); const { ctx, p } = await page(b, db);
      await upload(p, 40);
      ok((await reports(p)).length === 0, "a save that works sends no report");
      await ctx.close(); }
    { const db = H.seed(PHOTOS); db.failNext["storage-upload"] = { count: 1, status: 500, body: { statusCode: "500", error: "boom", message: "boom" } };
      const { ctx, p } = await page(b, db);
      await upload(p, 41);
      const r = await reports(p, "photo_upload"), all = await reports(p);
      ok(r.length === 1 && all.length === 1 && r[0].detail && r[0].detail.stage === "storage" && r[0].detail.status === 500,
        "a failed Storage upload sends exactly one 'photo_upload' report, stage storage, status 500 (" + JSON.stringify(all) + ")");
      await ctx.close(); }
    { const db = H.seed(PHOTOS); db.failNext["rpc/save_progress_photo"] = { count: 1, status: 500, body: { code: "XX000", message: "boom" } };
      const { ctx, p } = await page(b, db);
      await upload(p, 42);
      const r = await reports(p, "photo_upload"), all = await reports(p);
      ok(r.length === 1 && all.length === 1 && r[0].detail && r[0].detail.stage === "save", "a failed save (the rpc) sends exactly one 'photo_upload' report, stage save (" + JSON.stringify(all) + ")");
      await ctx.close(); }

    console.log("2. Deletes");
    { const db = H.seed(PHOTOS); db.failNext["rpc/delete_progress_photos"] = { count: 1, status: 500, body: { code: "XX000", message: "boom" } };
      const { ctx, p } = await page(b, db);
      await p.click(".pp-more"); await sleep(200); await p.click('[data-act="m-del-photo"]'); await sleep(200); await p.click('[data-act="del-yes"]'); await sleep(1500);
      const r = await reports(p, "photo_delete"), all = await reports(p);
      ok(r.length === 1 && all.length === 1 && r[0].detail && r[0].detail.status === 500, "a failed delete sends exactly one 'photo_delete' report with its status (" + JSON.stringify(all) + ")");
      await ctx.close(); }
  } catch (e) { ok(false, "suite crashed: " + ((e && e.stack) || e)); }
  await b.close();
  t.done();
})();
