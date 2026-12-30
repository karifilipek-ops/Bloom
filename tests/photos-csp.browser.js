// Progress photos under its real response headers (F4): the page is served by tests/serve-vercel.js, which sends the
// vercel.json headers (python's http.server sends none), so the enforced Content-Security-Policy applies. An init
// script registers a capturing securitypolicyviolation listener before any page script runs, and every flow (the
// viewer, compare, the upload sheet, the camera, the invite screen, the invite error and its Retry, the 'Before your
// first photo' consent sheet with a consent_required retry, withdrawing photo consent, the page's own 'Try again') must end with 0 violations and no report POSTed to /api/monitor/csp. Analytics follows the recorded
// D21 decision (tests/decisions.json): under A, no /ingest request and no window.posthog.
// The fake Supabase project (https://stagingtestref.supabase.co) is routed by Playwright; the camera is Chromium's.
//   BASE=http://localhost:8765 node tests/photos-csp.browser.js
// It starts tests/serve-vercel.js on VERCEL_PORT (default PORT + 1, PORT default 8765) unless VERCEL_BASE already
// answers.
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), http = require("http");
const H = require("./photos-harness.js");
const SV = require("./serve-vercel.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep;

const ROOT = path.join(__dirname, "..");
const PP = "camera=(self), microphone=(), geolocation=(), payment=()";
const DECISIONS = JSON.parse(fs.readFileSync(path.join(__dirname, "decisions.json"), "utf8"));
const D21 = DECISIONS.D21;
const PORT = +(process.env.PORT || (process.env.BASE ? new URL(process.env.BASE).port : 8765) || 8765);
const VPORT = +(process.env.VERCEL_PORT || PORT + 1);
// the silhouette runs only from same-origin MediaPipe (F4 vendoring); a tree without it fails the silhouette check
const SIL_SRC = fs.readFileSync(path.join(ROOT, "assets/js/photo-silhouette.js"), "utf8");
const VENDORED = fs.existsSync(path.join(ROOT, "assets/vendor/mediapipe")) && !/https?:\/\//.test(SIL_SRC.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

const answers = (url) => new Promise((r) => { const q = http.get(url, (res) => { res.resume(); r(res.statusCode); }); q.on("error", () => r(0)); q.setTimeout(1500, () => { q.destroy(); r(0); }); });
const until = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(step); } return false; };
const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
const file = (name) => ({ name, mimeType: "image/jpeg", buffer: H.img(name) });
async function openUpload(p) { await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="upload"]'); await sleep(150); }
async function pick(p, files) {
  await p.setInputFiles("input[data-files]", files);
  await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
  await sleep(100);
}

// before any page script: record every CSP violation (capturing, on window)
const WATCH = () => {
  window.__cspv = [];
  window.addEventListener("securitypolicyviolation", (e) => {
    // the site-wide report-only policy (Cross's) names the real Supabase projects, not this test's stand-in host, so
    // its reports about the stand-in are an artefact of the test; every enforced violation, and every other
    // report-only one, counts
    if (e.disposition === "report" && /^https:\/\/stagingtestref\.supabase\.co\//.test(e.blockedURI || "")) return;
    window.__cspv.push({ directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI, source: (e.sourceFile || "") + ":" + e.lineNumber, sample: e.sample || "", disposition: e.disposition });
  }, true);
};

(async () => {
  let srv = null, VBASE = process.env.VERCEL_BASE || "";
  if (!VBASE || !(await answers(VBASE + "/"))) { srv = await SV.start({ port: VPORT }); VBASE = srv.url; }
  const serverLog = async () => (srv ? srv.log.slice() : JSON.parse(await new Promise((r, j) => http.get(VBASE + "/__log", (res) => { let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => r(s)); }).on("error", j))).requests);
  console.log("serving the site with vercel.json headers on " + VBASE + "; D21 = " + D21 + "; MediaPipe " + (VENDORED ? "vendored (same origin)" : "not vendored on this branch"));
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  // a page on serve-vercel with the watcher, the document headers and every request recorded
  async function openPage(o) {
    const st = { docs: [], requests: [], consoleCsp: [], t0: Date.now() };
    const r = await H.open(b, Object.assign({ path: "/progress-photos/", base: VBASE, sessions: [[H.D60, "s0"], [H.D30, "s1"]], photos: [["s0", "front", "fig0.jpg"], ["s1", "front", "exif.jpg"], ["s1", "side", "fig1.jpg"]],
      init: WATCH, wait: 2500,
      before: async (ctx) => {
        ctx.on("request", (q) => st.requests.push(q.url()));
        ctx.on("response", (res) => { if (res.request().resourceType() === "document" && res.url().startsWith(VBASE + "/progress-photos")) st.docs.push(res); });
        ctx.on("page", (pg) => pg.on("console", (m) => { if (m.type() === "error" && /Content Security Policy/i.test(m.text())) st.consoleCsp.push(m.text().slice(0, 300)); }));
      } }, o || {}));
    return Object.assign(r, { st });
  }

  // the checks every flow ends with
  async function verify(label, p, st) {
    await sleep(700);                                            // reports are sent asynchronously
    const v = await p.evaluate(() => (window.__cspv || []).slice()).catch(() => [{ directive: "page gone" }]);
    const all = v.concat(st.consoleCsp.map((m) => ({ console: m })));
    ok(all.length === 0, label + ": 0 CSP violations" + (all.length ? " " + JSON.stringify(all).slice(0, 600) : ""));
    const reports = (await serverLog()).filter((l) => l.path.startsWith("/api/monitor/csp") && l.at >= st.t0);
    ok(reports.length === 0, label + ": no report reached /api/monitor/csp" + (reports.length ? " (" + reports.length + ")" : ""));
    const doc = st.docs[st.docs.length - 1];
    const hs = doc ? await doc.headersArray() : [];
    const vals = (k) => hs.filter((h) => h.name.toLowerCase() === k).map((h) => h.value);
    const csp = vals("content-security-policy");
    ok(!!doc && csp.length === 1 && /(^|;)\s*frame-ancestors 'none'\s*(;|$)/.test(csp[0]) && /(^|;)\s*report-uri \/api\/monitor\/csp\s*(;|$)/.test(csp[0]),
      label + ": the page's response has one enforced Content-Security-Policy with frame-ancestors 'none' and report-uri /api/monitor/csp");
    ok(vals("permissions-policy").length === 1 && vals("permissions-policy")[0] === PP, label + ": Permissions-Policy is '" + PP + "'");
    const stray = st.requests.filter((u) => !(u.startsWith(VBASE + "/") || u.startsWith(H.STG + "/") || /^(blob|data):/.test(u)));
    ok(stray.length === 0, label + ": every request went to the page origin or the fake project" + (stray.length ? " (" + stray.slice(0, 3).join(", ") + ")" : ""));
    const ingest = st.requests.filter((u) => u.startsWith(VBASE + "/ingest")).length + (await serverLog()).filter((l) => l.path.startsWith("/ingest") && l.at >= st.t0).length;
    if (D21 === "A") {
      ok(ingest === 0 && (await p.evaluate(() => typeof window.posthog === "undefined")), label + ": D21-A: no /ingest request and window.posthog is undefined");
    } else {
      const ph = await p.evaluate(() => ({ loaded: !!(window.posthog && window.posthog.__loaded), rec: !!(window.posthog && window.posthog.config && window.posthog.config.disable_session_recording) }));
      const got = (await serverLog()).some((l) => l.path === "/ingest/static/array.js" && l.status === 200 && l.at >= st.t0);
      ok(ph.loaded && ph.rec && got, label + ": D21-" + D21 + ": PostHog loaded from the pinned fixture with session recording off");
    }
  }

  { // the viewer: the selected photo and the thumbnails load from signed Storage links
    const { ctx, p, st, errors } = await openPage();
    ok(await until(async () => p.evaluate(() => { const im = document.querySelector("#photos .pp-img[src]"); return !!(im && im.complete && im.naturalWidth > 0); })), "viewer: the selected photo loads from its signed link");
    const thumbs = await p.$$('#photos .pp-thumbs button, #photos .pp-thumbs [data-act]');
    if (thumbs.length) { await thumbs[0].click(); await sleep(500); }
    ok(await p.evaluate(() => [...document.querySelectorAll("#photos img[src]")].every((im) => im.complete && im.naturalWidth > 0)), "viewer: every image on the page has loaded (none blocked)");
    await verify("viewer", p, st);
    ok(!errors.length, "viewer: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // compare: both photos and the wipe
    const { ctx, p, st, errors } = await openPage({ desktop: true });
    await p.click('[data-act="compare"]'); await sleep(800);
    ok(await until(async () => p.evaluate(() => { const ims = [...document.querySelectorAll("#photos img[src]")]; return ims.length >= 2 && ims.every((im) => im.complete && im.naturalWidth > 0); })), "compare: both photos load");
    await verify("compare", p, st);
    ok(!errors.length, "compare: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // the upload sheet: pick a fixture file, preview it, save it to Storage and the database
    const { ctx, p, st, db, errors } = await openPage();
    await openUpload(p); await pick(p, [file("fig2.jpg")]);
    await p.fill("input[name=up-date]", H.iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    await p.click('[data-act="up-save"]');
    ok(await until(async () => (await states(p))[0] === "saved", 10000), "upload: the picked photo is saved");
    await sleep(400); if (db.idle) await db.idle();
    await verify("upload", p, st);
    ok(!errors.length, "upload: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // the camera: capture, review, use; the silhouette from same-origin MediaPipe once it is vendored
    const { ctx, p, st, errors } = await openPage();
    await p.click('[data-act="add"]'); await sleep(200); await p.click('.pp-sheet [data-act="camera"]');
    ok(await until(async () => p.evaluate(() => { const v = document.querySelector(".cam video"); return !!(v && v.readyState >= 2 && v.videoWidth > 0); }), 8000), "camera: the camera preview plays");
    if (VENDORED) {
      await p.click('[data-a="sil"]');
      await until(async () => (await p.evaluate(() => window.BMCamera._state().silState)) !== "loading", 30000, 300);
      const s = await p.evaluate(() => window.BMCamera._state().silState);
      ok(s === "on" || s === "noperson", "camera: the silhouette loads MediaPipe and the model from this site and runs (" + s + ")");
    } else {
      // MediaPipe is vendored on this branch (F4): a tree without it fails here instead of skipping the silhouette flow
      ok(false, "camera: the silhouette loads MediaPipe and the model from this site and runs (assets/vendor/mediapipe is missing, or photo-silhouette.js names another host)");
    }
    while (!/Timer off/.test(await H.text(p, '[data-a="timer"]'))) await p.click('[data-a="timer"]');   // 10 s by default
    await p.click('[data-a="shutter"]');
    ok(await until(() => p.isVisible(".cam-shot"), 5000), "camera: a photo is captured for review");
    await p.click('[data-a="use"]'); await sleep(800);
    ok(/Save 1 photo/.test(await H.text(p, ".cam-tray")), "camera: Use photo keeps it");
    await verify("camera" + (VENDORED ? " with the silhouette" : ""), p, st);
    ok(!errors.length, "camera: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // the invite screen: no longer a member (db member false), found out by a refused save
    const { ctx, p, st, db } = await openPage();
    await openUpload(p); await pick(p, [file("fig2.jpg")]);
    await p.fill("input[name=up-date]", H.iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    db.member = false;
    await p.click('[data-act="up-save"]');
    ok(await until(async () => !!(await p.$(".mb-invite"))), "invite: a member no longer on the list lands on the invite screen");
    await verify("invite", p, st);
    await ctx.close(); }

  { // the invite error: the save is refused and member_me can't answer (failNext 'rpc/member_me'), then Retry works
    const { ctx, p, st, db } = await openPage();
    await openUpload(p); await pick(p, [file("fig2.jpg")]);
    await p.fill("input[name=up-date]", H.iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    db.failNext["storage-upload"] = { count: 1, status: 403, body: { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" } };
    db.failNext["rpc/member_me"] = 1;
    await p.click('[data-act="up-save"]');
    ok(await until(async () => (await states(p))[0] === "failed") && !(await p.$(".mb-invite")) && await p.isVisible('[data-act="up-retry"]'), "invite error: the refused save with member_me unanswered fails with Retry, not the invite screen");
    await p.click('[data-act="up-retry"]');
    ok(await until(async () => (await states(p))[0] === "saved", 10000), "invite error: Retry saves the photo");
    await verify("invite error and Retry", p, st);
    await ctx.close(); }

  { // F1: the membership check can't answer on arrival: the invite error variant, and its 'Try again' (data-act=mb-reload,
    // a delegated listener, no inline handler) reloads the page; an uninvited account's invite card on arrival
    const db = H.seed({ sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] });
    db.failNext["rpc/member_me"] = 1;
    const { ctx, p, st } = await openPage({ db });
    ok(await until(async () => !!(await p.$('#photos .mb-invite [data-act="mb-reload"]'))), "invite error on arrival: the 'couldn't check' card with Try again (data-act=mb-reload)");
    const nav = p.waitForNavigation({ timeout: 6000 }).then(() => true, () => false);
    await p.click('#photos [data-act="mb-reload"]');
    ok(await nav, "invite error on arrival: Try again reloads the page");
    ok(await until(async () => p.evaluate(() => { const im = document.querySelector("#photos .pp-img[src]"); return !!(im && im.complete && im.naturalWidth > 0); })), "invite error on arrival: after the reload the photos show");
    await verify("invite error on arrival and its Try again", p, st);
    await ctx.close(); }
  { const db = H.seed({ sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]], dbOpts: { member: false } });
    const { ctx, p, st } = await openPage({ db });
    ok(await until(async () => !!(await p.$("#photos .mb-invite"))), "uninvited on arrival: the invite card shows");
    await verify("uninvited on arrival", p, st);
    await ctx.close(); }
  { // the 'Before your first photo' sheet (F10): no consent rows, Upload > the sheet > tick > Continue > the picker,
    // then a save refused with consent_required reopens it and the upload retries
    const db = H.seed({ sessions: [[H.D60, "s0"]], photos: [["s0", "front", "fig0.jpg"]], dbOpts: { consent: false } });
    const { ctx, p, st, errors } = await openPage({ db });
    await openUpload(p);
    ok(await until(async () => !!(await p.$("dialog.pp-consent[open]"))), "consent sheet: Upload with no consent rows opens 'Before your first photo'");
    await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
    ok(await until(async () => !(await p.$("dialog.pp-consent[open]")) && !!(await p.$("dialog.pp-sheet[open] input[data-files]"))), "consent sheet: Continue saves consent and opens the picker");
    await pick(p, [file("fig2.jpg")]);
    await p.fill("input[name=up-date]", H.iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    db.tables.health_consents = [];
    await p.click('[data-act="up-save"]');
    ok(await until(async () => !!(await p.$("dialog.pp-consent[open] .pp-chealth"))), "consent sheet: a save refused with consent_required reopens it with the health paragraph");
    await p.check("dialog.pp-consent input[name=pp-consent-age]"); await p.click('dialog.pp-consent [data-act="c-yes"]');
    ok(await until(async () => (await states(p))[0] === "saved", 10000), "consent sheet: after Continue the upload retries and saves");
    await verify("consent sheet", p, st);
    ok(!errors.length, "consent sheet: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // withdrawing photo consent (F10): the confirm sheet, the rpc and the wipe, then the empty state
    const { ctx, p, st, errors } = await openPage();
    await p.click('[data-act="withdraw"]'); await sleep(300); await p.click('[data-act="w-yes"]');
    ok(await until(async () => !!(await p.$(".pp-empty"))), "withdraw: confirming withdraws photo consent and shows the empty state");
    await verify("withdraw", p, st);
    ok(!errors.length, "withdraw: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  { // the page couldn't load its photos: 'Try again' loads them
    const db = H.seed({ sessions: [[H.D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] });
    db.failNext.progress_photos = 1;
    const { ctx, p, st } = await openPage({ db });
    ok(await until(async () => /Couldn.t load your photos/.test(await H.text(p, "#photos"))), "load error: 'Couldn’t load your photos.' with Try again");
    await p.click('#photos [data-act="reload"]');
    ok(await until(async () => p.evaluate(() => { const im = document.querySelector("#photos .pp-img[src]"); return !!(im && im.complete && im.naturalWidth > 0); })), "load error: Try again loads the photos");
    await verify("load error and Try again", p, st);
    await ctx.close(); }

  { // the watcher really sees a violation, so '0 violations' above means something
    const { ctx, p, st } = await openPage();
    await p.evaluate(() => { const s = document.createElement("script"); s.textContent = "window.__inlineRan = 1"; document.head.appendChild(s); });
    await sleep(500);
    const v = await p.evaluate(() => window.__cspv.slice()), ran = await p.evaluate(() => !!window.__inlineRan);
    ok(!ran && v.some((x) => /^script-src/.test(x.directive)), "control: an injected inline script is blocked and the watcher records the violation (" + v.map((x) => x.directive).join(", ") + ")");
    const doc = st.docs[st.docs.length - 1], hs = doc ? await doc.headersArray() : [];
    const re = hs.filter((h) => h.name.toLowerCase() === "reporting-endpoints").map((h) => h.value);
    ok(re.length === 1 && re[0] === 'csp="/api/monitor/csp"', "control: Reporting-Endpoints names csp=\"/api/monitor/csp\", the group the CSP's report-to uses");
    await ctx.close(); }

  { // the report-uri route (Safari, Firefox): the same policy without report-to really POSTs to /api/monitor/csp, and
    // serve-vercel logs it, so 'no report reached /api/monitor/csp' above can fail. (Chromium sends report-to through
    // the Reporting API, which it doesn't deliver to an http://localhost endpoint, so the watcher is its evidence.)
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
    cfg.headers.forEach((r) => r.headers.forEach((h) => { if (h.key === "Content-Security-Policy") h.value = h.value.replace(/;\s*report-to [^;]+/, ""); }));
    const tmp = path.join(require("os").tmpdir(), "bm-csp-report-uri-" + process.pid + ".json");
    fs.writeFileSync(tmp, JSON.stringify(cfg));
    const alt = await SV.start({ port: 0, config: tmp });
    const { ctx, p } = await openPage({ base: alt.url });
    await p.evaluate(() => { const s = document.createElement("script"); s.textContent = "1"; document.head.appendChild(s); });
    await until(async () => alt.log.some((l) => l.path === "/api/monitor/csp"), 10000, 200);
    const rep = alt.log.filter((l) => l.path === "/api/monitor/csp" && l.method === "POST");
    ok(rep.length >= 1 && /application\/csp-report/.test(rep[0].type) && /script-src-elem/.test(rep[0].body) && /frame-ancestors 'none'/.test(rep[0].body),
      "control: through report-uri, the browser POSTs the violation report to /api/monitor/csp and serve-vercel logs it (" + rep.length + ")");
    await ctx.close(); await alt.close(); fs.unlinkSync(tmp); }

  await b.close();
  if (srv) await srv.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.stack || e.message); process.exit(1); });
