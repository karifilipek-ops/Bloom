// The progress-photos page's required loaders report their own failures (F4, Cross's X4 contract: monitor.js leaves a
// failed script load alone when the element has its own onerror, so a loader that matters calls window.BMReport):
// the camera's scripts (photos.js loadScript) report once per failed load, and the silhouette's MediaPipe library
// (photo-silhouette.js) reports once per page however often it's retried. With nothing failing, nothing is reported,
// and the silhouette loads MediaPipe from the page's own origin (assets/vendor/mediapipe), never from a third party.
// The failure cases run the page's real monitor.js and read what it POSTs to /api/monitor/report (routed here), so
// only the detail monitor.js keeps (stage, status, code) counts. The no-failure case also puts a recording stub in place
// of window.BMReport before any page script runs. The camera is Chromium's fake camera.
//   BASE=http://localhost:8765 node tests/photos-loaders.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;
const PHOTOS = { path: "/progress-photos/", sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] };
const VENDOR = "/assets/vendor/mediapipe/0.10.21/";

// a BMReport that records every call; a later assignment (a real monitor.js) can't replace the recorder
function stub() {
  const calls = [];
  Object.defineProperty(window, "__reports", { value: calls });
  Object.defineProperty(window, "BMReport", { configurable: false, get: () => function (kind, detail) { calls.push({ kind, detail }); }, set: () => {} });
}
// o.real: no stub; the real monitor.js reports, and r.sent() is every body it POSTed to the monitor endpoint
async function page(b, o = {}) {
  const reqs = [], sent = [];
  const r = await H.open(b, Object.assign({}, PHOTOS, {
    init: o.real ? undefined : stub,
    before: async (ctx) => {
      ctx.on("request", (q) => reqs.push(q.url()));
      await ctx.route("**/api/monitor/**", (q) => { try { sent.push(JSON.parse(q.request().postData() || "null")); } catch (e) { sent.push(null); } return q.fulfill({ status: 204, body: "" }); });
      for (const re of o.abort || []) await ctx.route(re, (q) => q.abort());
    },
  }));
  r.reqs = reqs; r.sent = () => sent.slice();
  return r;
}
const reports = (p) => p.evaluate(() => window.__reports.slice());
// the photos_library reports monitor.js actually sent (kind report)
const libReports = (r) => r.sent().filter((x) => x && x.kind === "report" && x.message === "photos_library");
async function openCamera(p) {
  await p.click('[data-act="add"]'); await sleep(200);
  await p.click('.pp-sheet [data-act="camera"]'); await sleep(2500);
}
async function silSettled(p, ms) {
  for (let i = 0; i < ms / 250; i++) {
    const s = await p.evaluate(() => window.BMCamera && window.BMCamera._state().silState);
    if (s && s !== "loading") return s;
    await sleep(250);
  }
  return "loading";
}

(async () => {
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  { // the camera script fails to load: monitor.js sends exactly one report, stage load, code photo-camera
    const pg = await page(b, { real: true, abort: [/\/assets\/js\/photo-camera\.js(\?.*)?$/] }), { ctx, p } = pg;
    await openCamera(p); await sleep(500);
    const r = libReports(pg);
    ok(!(await p.$(".cam")), "camera script aborted: the camera does not open");
    ok(r.length === 1 && r[0].detail && r[0].detail.stage === "load" && r[0].detail.code === "photo-camera",
      "camera script aborted: monitor.js sends exactly one photos_library report, stage load, code photo-camera (" + JSON.stringify(r) + ")");
    await ctx.close(); }

  { // the vendored MediaPipe library fails to load: exactly one report, however often the silhouette retries
    const pg = await page(b, { real: true, abort: [/\/assets\/vendor\/mediapipe\/0\.10\.21\/vision_bundle\.mjs(\?.*)?$/] }), { ctx, p } = pg;
    await openCamera(p);
    ok(await p.isVisible(".cam"), "library aborted: the camera itself opens");
    await p.click('[data-a="sil"]');
    const s1 = await silSettled(p, 15000);
    ok(s1 === "failed", "library aborted: the silhouette says it couldn't load (state " + s1 + ")");
    for (let i = 0; i < 3; i++) {                     // off and on again: each turn-on retries the library
      await p.click('[data-a="sil"]'); await sleep(150);
      await p.click('[data-a="sil"]'); await silSettled(p, 15000);
    }
    await sleep(300);
    const r = libReports(pg);
    ok(r.length === 1 && r[0].detail && r[0].detail.stage === "load" && r[0].detail.code === "segmenter",
      "library aborted: monitor.js sends exactly one photos_library report (stage load, code segmenter) after 4 tries (" + JSON.stringify(r) + ")");
    await ctx.close(); }

  { // nothing aborted: zero reports; MediaPipe comes from the page's own origin
    const { ctx, p, reqs, errors } = await page(b);
    await openCamera(p);
    await p.click('[data-a="sil"]');
    const s = await silSettled(p, 60000);
    ok(s === "noperson" || s === "on", "no aborts: the silhouette runs the vendored MediaPipe to a result (state " + s + ")");
    const r = await reports(p);
    ok(r.length === 0, "no aborts: zero BMReport calls (" + JSON.stringify(r) + ")");
    const vend = reqs.filter((u) => u.startsWith(H.BASE + VENDOR)).map((u) => u.slice((H.BASE + VENDOR).length)).sort();
    ok(["deeplab_v3.tflite", "vision_bundle.mjs"].every((f) => vend.includes(f)) && vend.some((f) => /^wasm\/vision_wasm(_nosimd)?_internal\.wasm$/.test(f)),
      "no aborts: the library, its wasm and the model load from " + VENDOR + " (" + vend.join(", ") + ")");
    const away = reqs.filter((u) => /cdn\.jsdelivr\.net|storage\.googleapis\.com|unpkg\.com/.test(u));
    ok(away.length === 0, "no aborts: no request to jsDelivr or Google storage (" + away.join(", ") + ")");
    ok(!errors.length, "no aborts: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e && e.stack || e); process.exit(1); });
