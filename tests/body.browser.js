// Browser tests: the measurements sheet (profile) and progress photos (incl. camera, silhouette, compare).
//   python3 -m http.server 8765 (in the repo), then node tests/body.browser.js
// Supabase is a local fake (tests/fake-supabase.js); the camera is Chromium's fake camera. The silhouette uses the
// real MediaPipe library and model, downloaded once into tests/.cache (skipped with a notice if that isn't possible),
// and a real photo of a person (MediaPipe's own sample image).
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const F = require("./fake-supabase.js");
const BASE = process.env.BASE || "http://localhost:8765", STG = "https://stagingtestref.supabase.co", UID = "11111111-2222-3333-4444-555555555555";
const FIX = path.join(__dirname, "fixtures/photos"), CACHE = path.join(__dirname, ".cache"), MPV = "0.10.21";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (off) => { const d = new Date(); d.setDate(d.getDate() - off); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

// ---------- MediaPipe + a real person photo, cached ----------
function cache() {
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    if (!fs.existsSync(path.join(CACHE, "package/vision_bundle.mjs"))) execSync(`cd "${CACHE}" && npm pack @mediapipe/tasks-vision@${MPV} --silent && tar xzf mediapipe-tasks-vision-${MPV}.tgz`, { stdio: "ignore" });
    if (!fs.existsSync(path.join(CACHE, "deeplab.tflite"))) execSync(`curl -sf -o "${CACHE}/deeplab.tflite" https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite`);
    if (!fs.existsSync(path.join(CACHE, "person.jpg"))) execSync(`curl -sf -o "${CACHE}/person.jpg" https://storage.googleapis.com/mediapipe-assets/pose.jpg`);
    return true;
  } catch (e) { console.log("NOTE: couldn't download MediaPipe or the sample photo; silhouette checks are skipped"); return false; }
}
const HAVE_MP = cache();
const img = (n) => fs.readFileSync(path.join(FIX, n));

function seed(o = {}) {
  const weights = [];
  if (o.weights !== false) for (let i = 70; i >= 0; i -= 2) weights.push({ id: "w" + i, user_id: UID, logged_on: iso(i), weight: +(190 - (70 - i) * 0.08).toFixed(1), unit: "lb" });
  const ms = (o.ms || []).map((m, i) => Object.assign({ id: "m" + i, user_id: UID, side: null }, m));
  const files = {}, photos = [], sessions = (o.sessions || []).map(([off, id]) => ({ id, user_id: UID, taken_on: iso(off) }));
  (o.photos || []).forEach(([sid, angle, file], i) => {
    const p = UID + "/" + sid + "_" + angle + ".jpg", t = UID + "/" + sid + "_" + angle + "_t.jpg";
    const body = file === "person" ? fs.readFileSync(path.join(CACHE, "person.jpg")) : img(file);
    files[p] = { type: "image/jpeg", body }; files[t] = { type: "image/jpeg", body };
    photos.push({ id: "ph" + i, user_id: UID, session_id: sid, angle, path: p, thumb_path: t, mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null });
  });
  return F.makeDb({ tables: { weight_log: weights, body_measurements: ms, progress_photo_sessions: sessions, progress_photos: photos, profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] }, files });
}
async function open(b, o = {}) {
  const db = o.db || seed(o);
  const ctx = await b.newContext(Object.assign({}, o.desktop ? { viewport: { width: 1280, height: 900 } } : devices["iPhone 13"], { reducedMotion: "reduce", acceptDownloads: true, permissions: o.noCam ? [] : ["camera"] }));
  await F.install(ctx, STG, db, UID);
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: o.envOff ? 'window.BM_HABITS_ENV={"enabled":false};' : `window.BM_HABITS_ENV={"enabled":true,"supabaseUrl":"${STG}","supabaseKey":"k"};` }));
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  if (HAVE_MP) {
    await ctx.route(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MPV}/**`, (r) => {
      const p = new URL(r.request().url()).pathname.replace(`/npm/@mediapipe/tasks-vision@${MPV}/`, "");
      r.fulfill({ body: fs.readFileSync(path.join(CACHE, "package", p)), contentType: /\.m?js$/.test(p) ? "text/javascript" : p.endsWith(".wasm") ? "application/wasm" : "application/octet-stream", headers: { "access-control-allow-origin": "*" } });
    });
    await ctx.route("https://storage.googleapis.com/mediapipe-models/**", (r) => r.fulfill({ body: fs.readFileSync(path.join(CACHE, "deeplab.tflite")), headers: { "access-control-allow-origin": "*" } }));
  }
  await ctx.addInitScript(([s, deny]) => {
    window.__BM_ANALYTICS_TEST = true;
    if (!sessionStorage.getItem("seeded")) { localStorage.setItem("sb-stagingtestref-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); }
    if (deny && navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
  }, [F.session(UID, "t@example.com"), !!o.deny]);
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + (o.path || "/profile/")); await sleep(o.wait || 2200);
  return { ctx, p, db, errors };
}
const text = (p, s) => p.textContent(s).then((t) => (t || "").replace(/\s+/g, " ").trim()).catch(() => "");
const posts = (db, t) => db.log.filter((l) => l.startsWith("POST /rest/v1/" + t)).length;
async function layout(p, scope) {
  return p.evaluate((sc) => {
    const over = document.documentElement.scrollWidth > innerWidth + 1;
    const small = [...document.querySelectorAll(sc + " button, " + sc + " input, " + sc + " select, " + sc + " a")].filter((e) => {
      const b = e.getBoundingClientRect(); if (!b.width || !b.height || getComputedStyle(e).visibility === "hidden" || e.closest(".sr-only") || e.classList.contains("sr-only")) return false;
      if (e.type === "file" || e.closest(".pf-note, .pp-foot")) return false;
      return b.height < 43.5;
    }).map((e) => (e.className || e.tagName) + ":" + Math.round(e.getBoundingClientRect().height));
    return { over, small };
  }, scope);
}

(async () => {
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  console.log("1. Measurements: where they open");
  { const { ctx, p, errors } = await open(b);
    // members beta: measurements and photos are kept out of the profile's screens; the old link still opens the sheet
    ok(!/Log measurements|Progress photos/.test(await text(p, "#profile")), "members beta: no measurement or photo buttons on the profile");
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);
    ok(await p.isVisible("dialog.ms-sheet[open]") && /How to take measurements/.test(await text(p, ".ms-sheet")), "the sheet opens with a How to take measurements note the first time");
    const box = await p.$eval("dialog.ms-sheet", (d) => { const r = d.getBoundingClientRect(); return { bottom: Math.round(innerHeight - r.bottom), w: Math.round(r.width), vw: innerWidth }; });
    ok(box.bottom <= 1 && box.w >= box.vw - 1, "phone: a bottom sheet, full width");
    await p.click('.ms-intro [data-act="tips"]'); await sleep(100);
    ok((await p.$$(".ms-tips li")).length === 4 && /flat against your skin/.test(await text(p, ".ms-tips")), "the note expands to four short tips");
    await p.click('[data-act="intro-ok"]'); await sleep(100);
    ok(!(await p.$(".ms-intro")) && await p.isVisible('.ms-foot [data-act="tips"]'), "dismissed: a small How to measure link stays");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, p } = await open(b, { envOff: true });
    ok(!(await p.$(".pf-more2")), "a preview without the test database: no measurement or photo buttons");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { desktop: true });
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    const box = await p.$eval("dialog.ms-sheet", (d) => { const r = d.getBoundingClientRect(); return { w: Math.round(r.width), top: Math.round(r.top) }; });
    ok(box.w <= 480 && box.top > 20, "desktop: a compact dialog");
    await ctx.close(); }

  console.log("2. Measurements: logging");
  { const ms = [{ kind: "waist", measured_on: iso(14), value: 34.4, unit: "in", method: "navel" }];
    const { ctx, p, db, errors } = await open(b, { ms });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    ok((await p.inputValue("#ms-in-waist")) === "" && /Last: 34\.4 in/.test(await text(p, '[data-last="waist"]')), "the last reading is grey text, never prefilled");
    ok((await p.inputValue("input[name=ms-date]")) === iso(0), "date defaults to today");
    ok((await p.$$(".ms-row")).length === 5 && /Upper arm \(right\)/.test(await text(p, ".ms-rows")), "five measurements; limbs say which side");
    await p.fill("#ms-in-waist", "abc"); await p.click(".ms-save"); await sleep(200);
    ok(/Waist: enter a number/.test(await text(p, ".pf-err")) && !db.tables.body_measurements.some((r) => r.measured_on === iso(0)), "a bad value isn't saved, and says why");
    await p.fill("#ms-in-waist", "34"); await p.click('[data-act="unit"][data-u="cm"]'); await sleep(150);
    ok((await p.inputValue("#ms-in-waist")) === "86.4" && /Last: 87\.4 cm/.test(await text(p, '[data-last="waist"]')), "switching to cm converts what's typed (34 in = 86.4 cm) and the last reading");
    await p.click('[data-act="unit"][data-u="in"]'); await sleep(150);
    ok((await p.inputValue("#ms-in-waist")) === "34", "and back to inches");
    await p.fill("#ms-in-arm", "15.2");
    const n0 = posts(db, "body_measurements");
    await p.evaluate(() => { const b = document.querySelector(".ms-save"); b.click(); b.click(); }); await sleep(900);
    const saved = db.tables.body_measurements.filter((r) => r.measured_on === iso(0));
    ok(posts(db, "body_measurements") === n0 + 1, "a double tap saves once");
    ok(saved.length === 2 && saved.some((r) => r.kind === "waist" && +r.value === 34 && r.method === "navel" && r.side == null) && saved.some((r) => r.kind === "arm" && r.side === "right" && r.method === "mid_relaxed"),
      "saves only the filled fields, each with its method (and side for limbs); blanks are no reading, never zero");
    ok(/Saved waist, upper arm/.test(await text(p, ".ms-status")) && (await p.inputValue("#ms-in-waist")) === "", "says what was saved; the form is empty again");
    ok(/Saved for this date: 34 in/.test(await text(p, '[data-last="waist"]')), "the same date again: says saving replaces it");
    // closing with something typed
    await p.fill("#ms-in-hips", "40"); await p.click('[data-act="close"]'); await sleep(150);
    ok(await p.isVisible(".ms-ask") && await p.isVisible("dialog.ms-sheet[open]"), "closing with something typed asks first, inside the sheet");
    await p.click('[data-act="keep"]'); await sleep(100);
    ok((await p.inputValue("#ms-in-hips")) === "40", "Keep editing keeps it");
    await p.keyboard.press("Escape"); await sleep(150);
    ok(await p.isVisible(".ms-ask"), "Esc asks too");
    await p.click('[data-act="discard"]'); await sleep(200);
    ok(!(await p.isVisible("dialog.ms-sheet[open]")), "Discard closes it");
    // choose measurements, side
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    await p.click('[data-act="choose"]'); await sleep(150);
    await p.uncheck('input[name=ms-pick][value=hips]'); await p.check('input[name=ms-side][value=left]'); await sleep(100);
    await p.click('.ms-sheet [data-act="back"]'); await sleep(150);
    ok((await p.$$(".ms-row")).length === 4 && !(await p.$("#ms-in-hips")) && /Upper arm \(left\)/.test(await text(p, ".ms-rows")), "chosen measurements only; side shown");
    ok(/taken right side\. Saving replaces it/.test(await text(p, '[data-last="arm"]')) && !/Last:/.test(await text(p, '[data-last="arm"]')), "the other side's reading isn't shown as the last one; it says which side it was");
    await p.click('[data-act="close"]'); await sleep(150);
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    ok((await p.$$(".ms-row")).length === 4, "the choice is remembered");
    await p.click('[data-act="help"][data-k="thigh"]'); await sleep(100);
    ok(/crease at the top of the leg/.test(await text(p, ".ms-help")) && /same side: left/.test(await text(p, ".ms-help")) && (await p.$$(".ms-help")).length === 1, "a field's own placement help, only when opened");
    const r = await layout(p, ".ms-sheet");
    ok(!r.over && !r.small.length, "phone: no sideways scroll, targets at least 44px" + (r.small.length ? " (" + r.small.join(", ") + ")" : ""));
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("3. Measurements: history, chart, change next to trend weight");
  { const ms = [[56, 35.2], [42, 34.9], [28, 34.6], [14, 34.4], [0, 34.0]].map(([o, v]) => ({ kind: "waist", measured_on: iso(o), value: v, unit: "in", method: "navel" }));
    ms.push({ kind: "waist", measured_on: iso(7), value: 36, unit: "in", method: "other_spot" });
    ms.push({ kind: "chest", measured_on: iso(20), value: 41, unit: "in", method: "nipple_line" });
    const { ctx, p, db, errors } = await open(b, { ms });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    await p.click('[data-act="history"]'); await sleep(150);
    await p.click('[data-act="detail"][data-k="waist"]'); await sleep(200);
    const sum = await text(p, ".ms-sum");
    // the trend weights on those two dates, straight from the weight tracker's trend engine
    const T = require("../assets/js/trend.js"), r = T.compute(db.tables.weight_log.map((w) => ({ date: w.logged_on, kg: w.weight * T.KG_PER_LB })), { today: iso(0) });
    const at = (d) => r.days.find((x) => x.date === d).smoothed / T.KG_PER_LB, dt = Math.round((at(iso(0)) - at(iso(56))) * 10) / 10;
    const want = "Trend weight " + (dt > 0 ? "+" : "\u2212") + Math.abs(dt).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " lb";
    ok(sum === "Over 8 weeks · Waist \u22121.2 in · " + want, "summary uses the trend weights of the same two dates: " + sum);
    ok((await p.$$(".ms-chart circle")).length === 5, "chart: only the readings taken the same way (5 of 6)");
    ok(/taken a different way, not in the chart/.test(await text(p, ".ms-ent")), "a reading taken another way is listed and labelled, not mixed in");
    await p.selectOption("select[name=ms-from]", iso(28)); await sleep(150);
    ok(/^Over 4 weeks · Waist −0\.6 in/.test(await text(p, ".ms-sum")) && new RegExp("\\(28 days\\)").test(await text(p, ".ms-sumbox")), "editable comparison dates; shows the dates and the real interval");
    // edit and delete
    const rowId = db.tables.body_measurements.find((x) => x.measured_on === iso(14)).id;
    await p.click(`[data-act="edit"][data-id="${rowId}"]`); await sleep(100);
    await p.fill("input[name=ms-edit]", "34.3"); await p.click(".ms-editform button[type=submit]"); await sleep(600);
    ok(+db.tables.body_measurements.find((x) => x.id === rowId).value === 34.3, "edit a reading");
    await p.click(`[data-act="del"][data-id="${rowId}"]`); await sleep(100);
    ok(/Delete .*\?/.test(await text(p, ".ms-confirm")), "delete asks first");
    await p.click('[data-act="del-yes"]'); await sleep(600);
    ok(!db.tables.body_measurements.some((x) => x.id === rowId) && (await p.$$(".ms-chart circle")).length === 4, "then deletes it");
    await p.click('.ms-sheet [data-act="back"]'); await sleep(150);
    await p.click('[data-act="detail"][data-k="chest"]'); await sleep(150);
    ok(/^Latest: 41 in · /.test(await text(p, ".ms-sum")) && !(await p.$(".ms-chart")), "one reading: just the latest, no change or chart");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const ms = [[40, 35], [0, 34]].map(([o, v]) => ({ kind: "waist", measured_on: iso(o), value: v, unit: "in", method: "navel" }));
    const { ctx, p } = await open(b, { ms, weights: false });
    await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
    await p.goto(BASE + "/profile/?open=measurements"); await sleep(2500);   // members beta: the profile has no button; the old link opens it
    await p.click('[data-act="history"]'); await sleep(150); await p.click('[data-act="detail"][data-k="waist"]'); await sleep(200);
    ok(/^Over 6 weeks · Waist −1 in$/.test(await text(p, ".ms-sum")) && /Trend weight isn’t available/.test(await text(p, ".ms-sumbox")), "no trend weight for those dates: the measurement change alone, and why");
    await ctx.close(); }

  console.log("4. Progress photos: viewer and timeline");
  const PHOTOS = { sessions: [[60, "s1"], [30, "s2"], [2, "s3"]], photos: [["s1", "front", "fig0.jpg"], ["s1", "side", "fig1.jpg"], ["s2", "front", "fig1.jpg"], ["s3", "front", HAVE_MP ? "person" : "fig2.jpg"], ["s3", "back", "fig2.jpg"]],
    ms: [{ kind: "waist", measured_on: iso(30), value: 34.5, unit: "in", method: "navel" }, { kind: "waist", measured_on: iso(29), value: 34.4, unit: "in", method: "navel" }] };
  { const { ctx, p, db, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    ok((await p.$eval(".pp-th[aria-pressed=true] small", (e) => e.textContent)) === (await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(2))), "opens on the latest session");
    await sleep(600);
    const src = await p.$eval(".pp-viewer .pp-frame .pp-img", (i) => i.getAttribute("src"));
    ok(/s3_front\.jpg\?token/.test(src) && !/_t\.jpg/.test(src), "the large photo is the full image (private signed link), not the thumbnail");
    ok(/^Trend weight \d+\.\d lb$/.test(await text(p, ".pp-w")), "the date's trend weight, from the weight tracker's own trend: " + await text(p, ".pp-w"));
    await p.click('[data-act="angle"][data-v="side"]'); await sleep(200);
    ok(/No side photo on/.test(await text(p, ".pp-missing")) && await p.isVisible('[data-act="add-angle"]'), "a missing angle says so (and offers to add it), never another angle");
    await p.click('[data-act="pick"][data-id="s2"]'); await sleep(300);
    ok(/Waist 34\.5 in/.test(await text(p, ".pp-ms")) && !/34\.4/.test(await text(p, ".pp-ms")), "measurements from that exact date only (not the next day's)");
    await p.$eval("[data-scrub]", (r) => { r.value = "0"; r.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(300);
    ok((await p.getAttribute(".pp-th[aria-pressed=true]", "data-id")) === "s1", "the scrubber snaps to saved sessions");
    const r = await layout(p, "#photos");
    ok(!r.over && !r.small.length, "phone: no sideways scroll, targets at least 44px" + (r.small.length ? " (" + r.small.join(", ") + ")" : ""));
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/progress-photos/", weights: false, sessions: [[5, "s1"]], photos: [["s1", "front", "fig0.jpg"]] });
    ok(/No weight for this date/.test(await text(p, ".pp-w")), "no weight near that date: says so, photos still show");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/progress-photos/" });
    ok(/No progress photos yet/.test(await text(p, "#photos")) && await p.isVisible('[data-act="add"]'), "empty: one clear action, Add photos");
    await ctx.close(); }
  { const { ctx, p } = await open(b, { path: "/progress-photos/", envOff: true });
    ok(/aren’t available yet/.test(await text(p, "#photos")), "a preview without the test database: not available");
    await ctx.close(); }

  console.log("5. Progress photos: upload, menu");
  { const { ctx, p, db, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(200);
    ok(/Take photo/.test(await text(p, ".pp-sheet")) && /Upload photos/.test(await text(p, ".pp-sheet")), "Add photos: Take photo or Upload photos");
    await p.click('[data-act="upload"]'); await sleep(200);
    await p.setInputFiles("input[data-files]", [path.join(FIX, "exif.jpg"), path.join(FIX, "fig0.jpg")]); await sleep(500);
    const dates = await p.$$eval("input[name=up-date]", (x) => x.map((i) => i.value));
    ok(dates[0] === "2026-11-20" && dates[1] === "" && /from the photo/.test(await text(p, ".pp-up li:first-child")) && /When was this taken/.test(await text(p, ".pp-up li:nth-child(2)")),
      "the date taken comes from the photo when it has one; otherwise it asks");
    const nFiles = Object.keys(db.files).length;
    await p.click('[data-act="up-save"]'); await sleep(400);
    ok(/Pick the date/.test(await text(p, ".pp-up li:nth-child(2)")) && Object.keys(db.files).length === nFiles, "nothing is uploaded until every photo has a date");
    await p.fill(".pp-up li:nth-child(2) input[name=up-date]", iso(2)); await p.dispatchEvent(".pp-up li:nth-child(2) input[name=up-date]", "change"); await sleep(150);
    ok((await p.$$eval('.pp-up [aria-pressed="true"]', (x) => x.map((e) => e.textContent))).join() === "Front,Side", "angles default to front, then side");
    db.failNext.storage = 1;
    await p.click('[data-act="up-save"]'); await sleep(2500);
    const st1 = await p.$$eval(".pp-ui", (x) => x.map((e) => e.className));
    ok(st1[0].includes("failed") && st1[1].includes("saved"), "a failed upload says so with Retry; the other still saves (" + st1.join(",") + ")");
    ok(!Object.keys(db.files).some((k) => /_front_/.test(k) && !db.tables.progress_photos.some((ph) => ph.path === k || ph.thumb_path === k) && !/^.*s\d_front/.test(k)), "a failed upload leaves no half-saved files");
    await p.click('[data-act="up-retry"]'); await sleep(2500);
    ok((await p.$$eval(".pp-ui", (x) => x.map((e) => e.className))).every((c) => c.includes("saved")), "Retry saves it");
    const nov20 = db.tables.progress_photo_sessions.find((s) => s.taken_on === "2026-11-20");
    const ph = nov20 && db.tables.progress_photos.find((x) => x.session_id === nov20.id);
    ok(ph && ph.angle === "front" && ph.source === "upload" && /2026-11-20T08:15/.test(ph.captured_at || "") && db.files[ph.path] && db.files[ph.thumb_path] && ph.path.startsWith(UID + "/"),
      "saved: a session for the date taken, the photo and a thumbnail in the account's own folder, capture time kept apart from upload time");
    await p.click('[data-act="sclose"]'); await sleep(200);
    // the same date and angle again: explicit replace
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="upload"]'); await sleep(150);
    await p.setInputFiles("input[data-files]", [path.join(FIX, "exif.jpg")]); await sleep(400);
    await p.click('[data-act="up-save"]'); await sleep(300);
    ok(/Tick Replace/.test(await text(p, ".pp-up")), "an angle that's already saved for that date needs Replace ticked");
    const oldPath = ph.path;
    await p.check("input[name=up-rep]"); await p.click('[data-act="up-save"]'); await sleep(1800);
    const ph2 = db.tables.progress_photos.find((x) => x.session_id === nov20.id && x.angle === "front");
    ok(ph2.path !== oldPath && !db.files[oldPath] && db.files[ph2.path], "replaced: the new photo saved, the old file removed");
    await p.click('[data-act="sclose"]'); await sleep(200);
    // menu: date, adjust, download, delete
    await p.click('[data-act="pick"][data-id="' + nov20.id + '"]'); await sleep(300);
    await p.click('[data-act="angle"][data-v="front"]'); await sleep(200);
    await p.click('[data-act="menu"]'); await sleep(150);
    ok(/Edit date/.test(await text(p, ".pp-menu")) && /Download/.test(await text(p, ".pp-menu")) && /Replace/.test(await text(p, ".pp-menu")) && /Delete/.test(await text(p, ".pp-menu")), "a small menu: edit date, adjust, download, replace, delete");
    const dl = p.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await p.click('[data-act="m-download"]');
    const d = await dl;
    ok(d && /^progress-2026-11-20-front\.jpg$/.test(d.suggestedFilename()), "download: progress-<date>-<angle>.jpg");
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-date"]'); await sleep(150);
    await p.fill("input[name=pp-date]", iso(2)); await p.dispatchEvent("input[name=pp-date]", "change"); await p.click('[data-act="date-save"]'); await sleep(300);
    ok(/already have photos for/.test(await text(p, ".pp-sheet")), "edit date: can't move onto a date that already has photos");
    await p.fill("input[name=pp-date]", "2026-11-19"); await p.dispatchEvent("input[name=pp-date]", "change"); await p.click('[data-act="date-save"]'); await sleep(600);
    ok(db.tables.progress_photo_sessions.find((s) => s.id === nov20.id).taken_on === "2026-11-19", "edit date: saved");
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-adjust"]'); await sleep(300);
    const before = db.files[ph2.path].body.length;
    await p.$eval('input[data-adj="s"]', (r) => { r.value = "1.2"; r.dispatchEvent(new Event("input", { bubbles: true })); });
    const fr = await p.$(".pp-viewer .pp-frame"), bb = await fr.boundingBox();
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.mouse.move(bb.x + bb.width / 2 + 30, bb.y + bb.height / 2, { steps: 4 }); await p.mouse.up();
    await p.click('[data-act="adj-save"]'); await sleep(600);
    const adj = db.tables.progress_photos.find((x) => x.id === ph2.id).adjust;
    ok(adj.s === 1.2 && adj.x > 0.05 && db.files[ph2.path].body.length === before, "adjust: size and position saved as numbers; the photo itself is unchanged");
    ok(/scale\(1\.2\)/.test(await p.$eval(".pp-viewer .pp-img", (i) => i.style.transform)), "and applied when shown");
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-del-session"]'); await sleep(150);
    await p.click('[data-act="del-yes"]'); await sleep(600);
    ok(!db.tables.progress_photo_sessions.some((s) => s.id === nov20.id) && !db.files[ph2.path] && !db.files[ph2.thumb_path], "delete: the session, its rows and its files are gone");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("6. Compare");
  { const { ctx, p, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    await p.click('[data-act="compare"]'); await sleep(600);
    const labels = await text(p, ".pp-clabels");
    const d1 = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(60)), d3 = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(2));
    ok(labels.startsWith(d1) && labels.includes(d3) && /Trend \d/.test(labels), "defaults to the earliest and latest front photos, dates and weights outside the image");
    ok((await p.getAttribute(".pp-div", "aria-valuenow")) === "50", "the divider starts halfway");
    await p.focus(".pp-div"); await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft");
    ok((await p.getAttribute(".pp-div", "aria-valuenow")) === "40", "keyboard moves the divider");
    const fr = await p.$(".pp-wipe"), bb = await fr.boundingBox(), y0 = await p.evaluate(() => scrollY);
    await p.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.6); await p.mouse.down(); await p.mouse.move(bb.x + bb.width * 0.8, bb.y + bb.height * 0.2, { steps: 6 }); await p.mouse.up();
    const v = +(await p.getAttribute(".pp-div", "aria-valuenow"));
    ok(v >= 78 && v <= 82 && (await p.evaluate(() => scrollY)) === y0 && (await text(p, ".pp-clabels")) === labels, "dragging moves only the divider: no scrolling, the dates stay");
    const clip = await p.$eval(".pp-top", (e) => getComputedStyle(e).clipPath);
    ok(/inset/.test(clip), "the earlier photo is clipped at the divider (" + clip + ")");
    await p.click('[data-act="cpick"][data-id="s2"]'); await sleep(300);
    ok((await text(p, ".pp-clabels")).startsWith(d1), "the timeline changes the later photo; the earlier one stays pinned");
    await p.click('[data-act="cangle"][data-v="side"]'); await sleep(300);
    ok((await text(p, ".pp-clabels")).startsWith(d1) && /No side photo on/.test(await text(p, ".pp-wipe")), "switching angle keeps the dates; a missing angle shows that state");
    await p.click('[data-act="cslot"][data-v="a"]'); await sleep(150); await p.click('[data-act="cpick"][data-id="s3"]'); await sleep(300);
    ok((await text(p, ".pp-clabels")).startsWith(await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(30))), "pick which side the timeline changes");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("7. Camera");
  { const { ctx, p, db, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(2500);
    const cam = await p.evaluate(() => { const s = window.BMCamera._state(), v = document.querySelector(".cam video"); return { live: !!(s.stream && s.stream.active), audio: s.stream ? s.stream.getAudioTracks().length : -1, w: v.videoWidth, timer: s.timer }; });
    ok(cam.live && cam.audio === 0 && cam.w > 0, "an in-page camera, video only (no microphone)");
    ok(cam.timer === 10 && /Timer 10s/.test(await text(p, '[data-a="timer"]')), "timer defaults to 10s");
    const stage = await p.$eval(".cam-stage", (e) => { const r = e.getBoundingClientRect(); return { r: r.width / r.height, top: r.top, bottom: r.bottom }; });
    const ctl = await p.$eval(".cam-shutter", (e) => e.getBoundingClientRect().top);
    ok(Math.abs(stage.r - 0.75) < 0.01 && ctl >= stage.bottom - 1, "a 3:4 preview, controls at the edges (not over the body)");
    ok(/Eyes/.test(await text(p, ".cam-guides")) && /Knees/.test(await text(p, ".cam-guides")) && /Center/.test(await text(p, ".cam-guides")), "thin guides: eye, knee and centre lines with small labels");
    // countdown and cancel
    await p.click('[data-a="shutter"]'); await sleep(1300);
    const n = await text(p, ".cam-n");
    ok(+n <= 9 && +n >= 8, "a large countdown (" + n + ")");
    await p.click('[data-a="cancel"]'); await sleep(1500);
    ok(!(await p.$(".cam-count")) && !(await p.$(".cam-shot")), "Cancel stops it: nothing captured");
    // timer cycles and is remembered
    await p.click('[data-a="timer"]');
    ok(/Timer off/.test(await text(p, '[data-a="timer"]')) && (await p.evaluate(() => localStorage.getItem("bm.photo.timer"))) === "0", "timer: Off / 3s / 5s / 10s, remembered");
    // capture, retake, use
    await p.click('[data-a="shutter"]'); await sleep(800);
    ok(await p.isVisible(".cam-shot") && /Retake/.test(await text(p, ".cam-bottom")) && /Use photo/.test(await text(p, ".cam-bottom")), "after capture: Retake or Use photo");
    ok(!(await p.evaluate(() => { const s = window.BMCamera._state(); return !!(s.stream && s.stream.active); })), "the camera pauses while reviewing");
    await p.click('[data-a="retake"]'); await sleep(1500); await p.click('[data-a="shutter"]'); await sleep(800); await p.click('[data-a="use"]'); await sleep(1500);
    ok(/Save 1 photo/.test(await text(p, ".cam-tray")) && /Side/.test(await text(p, '[data-a="angle"]')), "Use photo: kept for the session; on to the next angle");
    // silhouette: none yet for side today? there's a side photo from s1, so it's available; back exists too. Check "front" (the person photo)
    await p.click('[data-a="angle"]'); await p.click('[data-a="angle"]'); await sleep(100);
    ok(/Front/.test(await text(p, '[data-a="angle"]')), "the angle selector cycles");
    if (HAVE_MP) {
      await p.click('[data-a="sil"]');
      for (let i = 0; i < 60; i++) { if ((await p.evaluate(() => window.BMCamera._state().silState)) !== "loading") break; await sleep(500); }
      const sil = await p.evaluate(() => {
        const s = window.BMCamera._state(), c = document.querySelector(".cam-sil"), x = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let on = 0, white = 0, clear = 0; for (let i = 3; i < x.length; i += 4) { if (x[i] > 128) { on++; if (x[i - 1] > 240 && x[i - 2] > 240 && x[i - 3] > 240) white++; } else if (x[i] === 0) clear++; }
        return { state: s.silState, frac: on / (x.length / 4), white: white / Math.max(1, on), clear: clear / (x.length / 4), opacity: getComputedStyle(c).opacity, mirror: c.classList.contains("mirror") };
      });
      ok(sil.state === "on" && sil.frac > 0.03 && sil.frac < 0.6 && sil.white > 0.99 && sil.clear > 0.35, "silhouette: the person from the last front photo, white, background transparent (" + JSON.stringify(sil) + ")");
      ok(+sil.opacity === 0.2 && sil.mirror, "at 20% opacity, mirrored like the front-camera preview");
      await sleep(800);
      ok(db.tables.progress_photos.find((x) => x.id === "ph3").mask_path && Object.keys(db.files).some((k) => k.endsWith("_m.png")), "the outline is kept (made once, in the account's own folder)");
      await p.click('[data-a="flip"]'); await sleep(1500);
      ok(!(await p.$eval(".cam-sil", (c) => c.classList.contains("mirror"))), "rear camera: not mirrored");
      await p.click('[data-a="flip"]'); await sleep(1200);
    } else ok(true, "silhouette checks skipped (no MediaPipe download)");
    // guides: move the eye line, remembered per angle
    await p.click('[data-a="guides"]'); await p.click('[data-a="g-move"]'); await sleep(100);
    await p.focus('.cam-hd[data-line="eye"]'); for (let i = 0; i < 5; i++) await p.keyboard.press("ArrowDown");
    const g = await p.evaluate(() => JSON.parse(localStorage.getItem("bm.photo.guides")));
    ok(g && g.front && Math.abs(g.front.eye - 0.17) < 0.005 && !(g.side && g.side.eye), "Move lines: the eye line moves, remembered for this angle only");
    await p.click('[data-a="g-done"]');
    // save: the clean image, 3:4
    await p.click('[data-a="save"]'); await sleep(2500);
    const today = db.tables.progress_photo_sessions.find((s) => s.taken_on === iso(0));
    const saved = today && db.tables.progress_photos.find((x) => x.session_id === today.id && x.angle === "front");
    const dims = saved && await p.evaluate(async (u) => { const r = await fetch(u); const bmp = await createImageBitmap(await r.blob()); return [bmp.width, bmp.height]; }, STG + "/storage/v1/object/sign/progress-photos/" + saved.path + "?token=t");
    ok(saved && saved.source === "camera" && dims && Math.abs(dims[0] / dims[1] - 0.75) < 0.01, "Save: the camera photo saved for today, 3:4 (" + (dims || []).join("x") + ")");
    ok(!(await p.$(".cam")) && !(await p.evaluate(() => { const s = window.BMCamera._state(); return !!(s && s.stream); })), "the camera closes and stops");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // a clean capture: the guides and silhouette are only on screen
    const { ctx, p } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(2500);
    const same = await p.evaluate(async () => {
      const v = document.querySelector(".cam video"); v.pause();
      const vw = v.videoWidth, vh = v.videoHeight, sw = vh * 3 / 4, ref = document.createElement("canvas");
      ref.width = 300; ref.height = 400; ref.getContext("2d").drawImage(v, (vw - sw) / 2, 0, sw, vh, 0, 0, 300, 400);
      localStorage.setItem("bm.photo.timer", "0");
      window.BMCamera._state().timer = 0; document.querySelector('[data-a="shutter"]').click();
      await new Promise((r) => setTimeout(r, 900));
      const im = document.querySelector(".cam-shot"); await im.decode();
      const out = document.createElement("canvas"); out.width = 300; out.height = 400; out.getContext("2d").drawImage(im, 0, 0, 300, 400);
      const a = ref.getContext("2d").getImageData(0, 0, 300, 400).data, b = out.getContext("2d").getImageData(0, 0, 300, 400).data;
      let diff = 0, centre = 0; for (let i = 0; i < a.length; i += 4) diff += Math.abs(a[i] - b[i]);
      for (let y = 0; y < 400; y++) { const i = (y * 300 + 150) * 4; if (b[i] > 245 && b[i + 1] > 245 && b[i + 2] > 245) centre++; }
      return { mean: diff / (a.length / 4), centre };
    });
    ok(same.mean < 12 && same.centre < 40, "the captured photo is the camera image without guides or overlays (mean diff " + same.mean.toFixed(1) + ")");
    await ctx.close(); }
  { const { ctx, p } = await open(b, Object.assign({ path: "/progress-photos/", deny: true }, PHOTOS));
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(800);
    ok(/Camera access is off/.test(await text(p, ".cam-msg")) && await p.isVisible('.cam [data-a="upload"]'), "camera permission denied: says so, offers Upload");
    await p.click('.cam [data-a="upload"]'); await sleep(300);
    ok(!(await p.$(".cam")) && /Upload photos/.test(await text(p, ".pp-sheet")), "Upload instead opens the upload sheet");
    await ctx.close(); }
  { const { ctx, p } = await open(b, Object.assign({ path: "/progress-photos/" }, { sessions: [[3, "s1"]], photos: [["s1", "front", "fig0.jpg"]] }));
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(2000);
    await p.click('[data-a="angle"]'); await sleep(100); await p.click('[data-a="sil"]'); await sleep(600);
    ok(/Available after your first side photo/.test(await text(p, ".cam-rest")), "no earlier photo of that angle: Available after your first side photo");
    // backgrounding stops the camera and a countdown
    await p.click('[data-a="sil"]'); await p.click('[data-a="shutter"]'); await sleep(400);
    await p.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(200);
    const s = await p.evaluate(() => { const st = window.BMCamera._state(); return { stream: !!st.stream, count: st.count }; });
    ok(!s.stream && !s.count, "going to the background stops the camera and cancels the countdown");
    await p.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(1500);
    ok(await p.evaluate(() => !!window.BMCamera._state().stream), "and it comes back when the page does");
    await p.click('[data-a="close"]'); await sleep(200);
    ok(!(await p.$(".cam")), "Close leaves the camera");
    await ctx.close(); }

  console.log("8. Account deletion: one POST /api/account/delete; the server removes the photo files, then the account");
  { const { ctx, p, db, errors } = await open(b, PHOTOS);
    const n0 = Object.keys(db.files).filter((k) => k.startsWith(UID + "/")).length, rows0 = Object.values(db.tables).reduce((a, t) => a + t.length, 0);
    const pageReqs = []; p.on("request", (r) => pageReqs.push(r.method() + " " + new URL(r.url()).pathname));
    await p.goto(BASE + "/profile/?view=settings"); await sleep(2500);   // members beta: Delete account lives under Settings
    await p.click('[data-act="delete"]'); await sleep(900);
    const warn = await text(p, ".pf-zap .mb-body");
    const want = await p.evaluate(() => window.BMMembers.deleteWarning(window.BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); }));
    ok(warn === want + " Download your data first.", "the sheet's warning is BMMembers.deleteWarning(A) plus the download link: " + warn);
    ok(/body measurements, progress photos/.test(warn) && /saved results, weigh-ins with their notes and tags, your goals/.test(warn), "with Photos on it lists body measurements and progress photos");
    const off = await p.evaluate(() => window.BMMembers.deleteWarning({ photos: false, staging: false, user: () => ({ id: "x" }) }));
    ok(!/measurements|photos/.test(off) && /your name and character/.test(off), "with Photos off (A.photos false) neither photo phrase is listed: " + off.replace(/<[^>]+>/g, ""));
    await p.fill("#pf-confirm", "DELETE"); const mark = db.log.length;
    await p.click('[data-act="acct-yes"]'); await sleep(2500);
    const after = db.log.slice(mark).filter((l) => /storage\/v1|rpc\/delete_my_account|admin\/users/.test(l)).map((l) => l.split("?")[0].replace(UID, "<uid>"));
    ok(n0 > 0 && rows0 > 0 && Object.keys(db.files).filter((k) => k.startsWith(UID + "/")).length === 0 && Object.values(db.tables).every((t) => !t.length), "the photo files (" + n0 + ") and every row (" + rows0 + ") are gone");
    ok(after.join(" | ") === "POST /storage/v1/object/list/progress-photos | DELETE /storage/v1/object/progress-photos | POST /storage/v1/object/list/progress-photos | POST /rest/v1/rpc/delete_my_account | DELETE /auth/v1/admin/users/<uid>",
      "the server's order: list and remove the files until none are left, then delete_my_account, then the sign-in (" + after.join(" | ") + ")");
    const mine = pageReqs.filter((r) => /\/api\/account\/delete|\/api\/photos\/wipe|\/storage\/v1\/|rpc\/delete_my_account/.test(r));
    ok(mine.join(",") === "POST /api/account/delete" && db.apiLog.length === 1 && db.apiLog[0].status === 200, "the page itself sends exactly one POST /api/account/delete (D25-A) and nothing to Storage or the RPC (" + mine.join(",") + ")");
    ok(new URL(p.url()).pathname === "/" && /Your account and all your data were deleted\./.test(await text(p, ".bm-toast")), "it lands on / with 'Your account and all your data were deleted.'");
    ok(await p.evaluate(() => !Object.keys(localStorage).some((k) => /^sb-.*-auth-token/.test(k))), "no session is left in this browser");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("8b. Not in the beta (never invited, or revoked): the invite card deletes the account, its photo files and every row");
  for (const where of ["/profile/", "/trending-weight-tracker/"]) {
    const db = seed(PHOTOS); db.member = false;
    const { ctx, p, errors } = await open(b, { db, path: where, wait: 2600 });
    const n0 = Object.keys(db.files).filter((k) => k.startsWith(UID + "/")).length, rows0 = Object.values(db.tables).reduce((a, t) => a + t.length, 0);
    const btn = p.locator(".mb-invite [data-act=acct-delete]"); const box = await btn.boundingBox().catch(() => null);
    ok((await btn.count()) === 1 && box && box.height >= 48, where + ": the invite card has 'Delete my account and data', " + (box ? Math.round(box.height) : 0) + "px tall");
    await btn.click(); await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(500);
    const warn = await text(p, "dialog.mb-sheet[open] .pf-zap .mb-body");
    const want = await p.evaluate(() => window.BMMembers.deleteWarning(window.BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); }));
    ok(warn === want && /progress photos/.test(warn), where + ": the sheet is deleteWarning(A), without the download link: " + warn);
    await p.fill("dialog.mb-sheet[open] #pf-confirm", "DELETE"); const mark = db.log.length;
    await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
    const after = db.log.slice(mark).filter((l) => /storage\/v1|rpc\/delete_my_account|admin\/users/.test(l)).map((l) => l.split("?")[0].replace(UID, "<uid>"));
    ok(n0 > 0 && rows0 > 0 && !Object.keys(db.files).some((k) => k.startsWith(UID + "/")) && Object.values(db.tables).every((t) => !t.length) && db.deleted === true,
      where + ": the photo files (" + n0 + "), every row (" + rows0 + ") and the account are gone");
    ok(db.apiLog.length === 1 && db.apiLog[0].path === "/api/account/delete" && db.apiLog[0].status === 200 && after[0] === "POST /storage/v1/object/list/progress-photos" && after.slice(-2).join(" | ") === "POST /rest/v1/rpc/delete_my_account | DELETE /auth/v1/admin/users/<uid>",
      where + ": one POST /api/account/delete: files first, then delete_my_account, then the sign-in (" + after.join(" | ") + ")");
    ok(new URL(p.url()).pathname === "/" && /Your account and all your data were deleted\./.test(await text(p, ".bm-toast")) && await p.evaluate(() => !Object.keys(localStorage).some((k) => /^sb-.*-auth-token/.test(k))),
      where + ": signed out, on / with 'Your account and all your data were deleted.'");
    ok(!errors.length, where + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close();
  }

  console.log("9. Over 1,000 rows: Supabase answers at most max-rows rows per request (BMFetchAll pages through)");
  {
    // 1,200 daily weigh-ins ending today, trending down; 1,100 measurements (5 kinds a day); a photo session today
    const weights = [];
    for (let k = 1199; k >= 0; k--) weights.push({ id: "w" + k, user_id: UID, logged_on: iso(k), weight: +(180 + 50 * k / 1200 + Math.sin(k) * 0.8).toFixed(1), unit: "lb" });
    const KINDS = [["waist", "navel", null], ["hips", "widest", null], ["chest", "nipple_line", null], ["arm", "mid_relaxed", "right"], ["thigh", "mid_relaxed", "right"]];
    const measures = (n) => { const out = []; for (let i = 0; i < n; i++) { const [kind, method, side] = KINDS[i % 5], k = Math.floor(i / 5); out.push({ id: "m" + String(i).padStart(5, "0"), user_id: UID, kind, method, side, measured_on: iso(k), value: +(30 + k / 100 + (i % 5)).toFixed(1), unit: "in" }); } return out; };
    const T = require("../assets/js/trend.js");
    const r = T.compute(weights.map((w) => ({ date: w.logged_on, kg: w.weight * T.KG_PER_LB })), { today: iso(0) });
    const trendToday = r.days.find((x) => x.date === iso(0)).smoothed / T.KG_PER_LB;
    const fmt1 = (v) => (Math.round(v * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
    const gets = (db, t) => db.log.filter((l) => l.startsWith("GET /rest/v1/" + t + "?"));
    const mk = (maxRows, nMs) => F.makeDb({ maxRows, tables: { weight_log: weights.map((w) => Object.assign({}, w)), body_measurements: measures(nMs),
      progress_photo_sessions: [{ id: "s-today", user_id: UID, taken_on: iso(0) }],
      progress_photos: [{ id: "ph-today", user_id: UID, session_id: "s-today", angle: "front", path: UID + "/s-today_front.jpg", thumb_path: UID + "/s-today_front_t.jpg", mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null }],
      profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] },
      files: { [UID + "/s-today_front.jpg"]: { type: "image/jpeg", body: img("fig0.jpg") }, [UID + "/s-today_front_t.jpg"]: { type: "image/jpeg", body: img("fig0.jpg") } } });
    { const db = mk(1000, 1100);
      const { ctx, p, errors } = await open(b, { db, path: "/progress-photos/", wait: 3000 });
      ok(await text(p, ".pp-w") === "Trend weight " + fmt1(trendToday) + " lb", "progress photos, 1,200 weigh-ins at max-rows 1,000: today's photo shows the trend weight over all rows, " + fmt1(trendToday) + " lb (saw '" + await text(p, ".pp-w") + "')");
      const wl = gets(db, "weight_log"), bm = gets(db, "body_measurements");
      ok(wl.length >= 2 && wl.every((l) => /order=logged_on\.asc/.test(l) && /limit=1000/.test(l) && !/offset=/.test(l)), "weight_log read in " + wl.length + " keyset pages (order=logged_on.asc, limit=1000, no offset)");
      ok(bm.length >= 2 && bm.slice(1).every((l) => /order=measured_on\.asc,id\.asc/.test(decodeURIComponent(l)) && /or=\(measured_on\.gt\./.test(decodeURIComponent(l))), "body_measurements (1,100 rows) read in " + bm.length + " pages with the two-key cursor");
      ok(gets(db, "progress_photo_sessions").some((l) => /order=taken_on\.asc,id\.asc/.test(decodeURIComponent(l))) && gets(db, "progress_photos").some((l) => /order=id\.asc/.test(l)), "photo sessions and photos are read through the pager too");
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close(); }
    { const db = mk(500, 1300);
      const { ctx, p, errors } = await open(b, { db });
      await p.evaluate(() => localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true })));
      await p.goto(BASE + "/profile/?open=measurements"); await sleep(3000);
      const lastWaist = await text(p, '[data-last="waist"]'), dayTxt = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(0));
      ok(/^Saved for this date: /.test(lastWaist) || new RegExp("· " + dayTxt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$").test(lastWaist), "measurements sheet, 1,300 rows at max-rows 500: the newest waist reading (today) is the latest: " + lastWaist);
      await p.click('[data-act="history"]'); await sleep(200);
      const hist = await p.$$eval(".ms-item small", (e) => e.map((x) => x.textContent));
      ok(hist.length === 5 && hist.every((h) => /· 260 readings$/.test(h)), "History counts every reading: 5 kinds x 260 (" + hist.join(" | ") + ")");
      const bm = gets(db, "body_measurements");
      ok(bm.length === 4 && bm.every((l) => /order=measured_on\.asc,id\.asc/.test(decodeURIComponent(l)) && !/offset=/.test(l)), "measurements: " + bm.length + " keyset requests (3 pages of at most 500, then the empty stop page), no offset paging");
      await p.click('[data-act="detail"][data-k="waist"]'); await sleep(250);
      const sum = await text(p, ".ms-sum");
      const at = (d) => r.days.find((x) => x.date === d).smoothed / T.KG_PER_LB, dt = Math.round((at(iso(0)) - at(iso(259))) * 10) / 10;
      const want = "Trend weight " + (dt > 0 ? "+" : "\u2212") + fmt1(Math.abs(dt)) + " lb";
      ok(sum.endsWith(want), "the waist detail's change uses the trend weights of all 1,200 weigh-ins (" + want + "): " + sum);
      ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close(); }
  }

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
