// Browser tests: the measurements sheet (profile) and progress photos (incl. camera, silhouette, compare).
//   python3 -m http.server 8765 (in the repo), then node tests/body.browser.js
// Supabase is a local fake (tests/fake-supabase.js); the camera is Chromium's fake camera. The silhouette uses the
// real MediaPipe library and model, which the page loads from this site (assets/vendor/mediapipe, F4), and a real
// photo of a person: tests/fixtures/photos/person.jpg (CC0; source in tests/fixtures/README.md, F12). Without it the
// test falls back to MediaPipe's own sample image, downloaded once into tests/.cache. A run that downloads it fails the network check
// (the download leaves the machine); with neither photo the silhouette checks are skipped with a notice, or fail
// when CI is set.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const F = require("./fake-supabase.js");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
const BASE = process.env.BASE || "http://localhost:8765", STG = "https://stagingtestref.supabase.co", UID = "11111111-2222-3333-4444-555555555555";
const FIX = path.join(__dirname, "fixtures/photos"), CACHE = path.join(__dirname, ".cache");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (off) => { const d = new Date(); d.setDate(d.getDate() - off); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
// Seeded photo dates sit about 30 and 60 days back (D30, D60). They must never land on the fixtures' own dates (the
// photo's EXIF day 2026-11-20, the edit-date target 2026-11-19, and the days beside them), or a test meets a date that
// already has photos; on the days they would, the seeded date moves a few days further back.
const FIXED_DAYS = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"];
const clear = (off) => { while (FIXED_DAYS.includes(iso(off))) off++; return off; };
const D30 = clear(30), D60 = clear(60);

// ---------- a real person photo (MediaPipe itself is served by the site, assets/vendor/mediapipe) ----------
// The committed fixture wins once it exists (F12); until then the sample photo is fetched once into tests/.cache.
const SAMPLE = "https://storage.googleapis.com/mediapipe-assets/pose.jpg";
function personPhoto() {
  const fixture = path.join(FIX, "person.jpg"), cached = path.join(CACHE, "person.jpg");
  if (fs.existsSync(fixture)) return fixture;
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    // the download is a request off this machine: the network check records it and fails (F12-A4 removes it)
    if (!fs.existsSync(cached)) { NN.note("curl " + SAMPLE); execSync(`curl -sf -o "${cached}" ${SAMPLE}`); }
    return cached;
  } catch (e) {
    const why = "no person photo (tests/fixtures/photos/person.jpg isn't committed yet and the sample couldn't be downloaded)";
    // in CI the silhouette checks must run: a missing photo is a failure there, a notice elsewhere
    if (process.env.CI) ok(false, "the person photo for the silhouette checks is available: " + why);
    else console.log("NOTE: " + why + "; silhouette checks are skipped");
    return null;
  }
}
const PERSON = personPhoto(), HAVE_PERSON = !!PERSON;
const img = (n) => fs.readFileSync(path.join(FIX, n));

function seed(o = {}) {
  const weights = [];
  if (o.weights !== false) for (let i = 70; i >= 0; i -= 2) weights.push({ id: "w" + i, user_id: UID, logged_on: iso(i), weight: +(190 - (70 - i) * 0.08).toFixed(1), unit: "lb" });
  const ms = (o.ms || []).map((m, i) => Object.assign({ id: "m" + i, user_id: UID, side: null }, m));
  const files = {}, photos = [], sessions = (o.sessions || []).map(([off, id]) => ({ id, user_id: UID, taken_on: iso(off) }));
  (o.photos || []).forEach(([sid, angle, file], i) => {
    const p = UID + "/" + sid + "_" + angle + ".jpg", t = UID + "/" + sid + "_" + angle + "_t.jpg";
    const body = file === "person" ? fs.readFileSync(PERSON) : img(file);
    files[p] = { type: "image/jpeg", body }; files[t] = { type: "image/jpeg", body };
    photos.push({ id: "ph" + i, user_id: UID, session_id: sid, angle, path: p, thumb_path: t, mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null });
  });
  return F.makeDb({ tables: { weight_log: weights, body_measurements: ms, progress_photo_sessions: sessions, progress_photos: photos, profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] }, files });
}
async function open(b, o = {}) {
  const db = o.db || seed(o);
  const ctx = await b.newContext(Object.assign({}, o.desktop ? { viewport: { width: 1280, height: 900 } } : devices["iPhone 13"], { reducedMotion: "reduce", acceptDownloads: true, permissions: o.noCam ? [] : ["camera"] }, o.ctxOpts || {}));
  await F.install(ctx, STG, db, UID);
  if (o.init) await ctx.addInitScript(o.init);
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: o.envOff ? 'window.BM_HABITS_ENV={"enabled":false};' : `window.BM_HABITS_ENV={"enabled":true,"supabaseUrl":"${STG}","supabaseKey":"k"};` }));
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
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
    // A9a: the test site shows the profile's photo and measurement entry (body-entry.js); its taps are checked there
    ok(/Progress photos|Photos/.test(await text(p, "#profile")) && !!(await p.$('#profile [data-act="measure"]')), "test site: the profile shows the Progress photos and Measurements entry");
    // A9a direction 2 (Tony, 2026-12-19): two check-in keys right after the weight card, each at least 48px tall;
    // the other two directions and the ?a9a= switch are gone
    const keys = await p.evaluate(() => {
      const g = document.querySelector("#profile .a9a-2"); if (!g) return null;
      const prev = g.previousElementSibling;
      return { n: document.querySelectorAll("#profile [data-a9a]").length, after: !!prev && !prev.matches(".mb-hero"),
        labels: [...g.children].map((k) => k.textContent.trim()).join(","), h: [...g.children].map((k) => Math.round(k.getBoundingClientRect().height)),
        others: !!document.querySelector("#profile .a9a-1, #profile .a9a-3") };
    });
    ok(keys && keys.n === 1 && keys.after && keys.labels === "Photos,Measure" && keys.h.every((x) => x >= 48) && !keys.others,
      "A9a: the Photos and Measure keys sit under the weight card, 48px or taller, and no other direction shows" + (keys ? " (" + JSON.stringify(keys) + ")" : ""));
    await p.click('#profile .a9a-2 [data-act="measure"]'); await sleep(600);
    ok(await p.isVisible("dialog.ms-sheet[open]"), "A9a: one tap on the profile's Measure key opens the measurements sheet");
    await p.keyboard.press("Escape"); await sleep(300);
    await p.goto(BASE + "/profile/?a9a=1"); await sleep(2500);
    ok(!!(await p.$("#profile .a9a-2")) && !(await p.$("#profile .a9a-1")), "A9a: ?a9a=1 no longer switches direction");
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
    // both sides of a day are kept (D37-A): today's right reading is neither the left side's last reading nor replaced by a left save
    ok(await text(p, '[data-last="arm"]') === "No reading yet", "the other side's reading isn't shown as the last one, and a save on this side doesn't replace it");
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
  const PHOTOS = { sessions: [[D60, "s1"], [D30, "s2"], [2, "s3"]], photos: [["s1", "front", "fig0.jpg"], ["s1", "side", "fig1.jpg"], ["s2", "front", "fig1.jpg"], ["s3", "front", HAVE_PERSON ? "person" : "fig2.jpg"], ["s3", "back", "fig2.jpg"]],
    ms: [{ kind: "waist", measured_on: iso(D30), value: 34.5, unit: "in", method: "navel" }, { kind: "waist", measured_on: iso(D30 - 1), value: 34.4, unit: "in", method: "navel" }] };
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
    ok(dates[0] === "2026-11-20" && dates[1] === iso(0) && /from the photo/.test(await text(p, ".pp-up li:first-child")) && /When was this taken/.test(await text(p, ".pp-up li:nth-child(2)")),
      "the date taken comes from the photo when it has one; otherwise today, under the question 'When was this taken?'");
    const nFiles = Object.keys(db.files).length;
    await p.fill(".pp-up li:nth-child(2) input[name=up-date]", ""); await p.dispatchEvent(".pp-up li:nth-child(2) input[name=up-date]", "change"); await sleep(150);   // a date cleared by hand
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
    await closesItself(p, "upload of 2, after Retry");
    // the same date and angle again: explicit replace
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="upload"]'); await sleep(150);
    await p.setInputFiles("input[data-files]", [path.join(FIX, "exif.jpg")]); await sleep(400);
    await p.click('[data-act="up-save"]'); await sleep(300);
    ok(/Tick Replace/.test(await text(p, ".pp-up")), "an angle that's already saved for that date needs Replace ticked");
    const oldPath = ph.path;
    await p.check("input[name=up-rep]"); await p.click('[data-act="up-save"]'); await sleep(1800);
    const ph2 = db.tables.progress_photos.find((x) => x.session_id === nov20.id && x.angle === "front");
    ok(ph2.path !== oldPath && !db.files[oldPath] && db.files[ph2.path], "replaced: the new photo saved, the old file removed");
    await closesItself(p, "Replace ticked");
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
    const d1 = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(D60)), d3 = await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(2));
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
    ok((await text(p, ".pp-clabels")).startsWith(await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(D30))), "pick which side the timeline changes");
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
    if (HAVE_PERSON) {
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
      const mk = Object.keys(db.files).find((k) => k.endsWith("_m.png")), mch = mk ? pngChunks(db.files[mk].body) : [];
      ok(mch[0] === "IHDR" && !mch.some((c) => ["tEXt", "eXIf", "iTXt", "zTXt"].includes(c)), "the stored outline PNG has no text or eXIf chunks (" + mch.join(",") + ")");
      await p.click('[data-a="flip"]'); await sleep(1500);
      ok(!(await p.$eval(".cam-sil", (c) => c.classList.contains("mirror"))), "rear camera: not mirrored");
      await p.click('[data-a="flip"]'); await sleep(1200);
    } else console.log("NOTE silhouette checks not run: no person photo (tests/fixtures/photos/person.jpg, F12-A4 Tony step)");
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

  // ---------- 10-16: the upload pipeline (F2), sessions and angles on the client (F7), location and camera data (F3) ----------
  const UP = "POST /storage/v1/object/progress-photos/";
  const LIM = { sessions: 1100, files: 10000, bytes: 5368709120 };
  const uploads = (db, from = 0) => db.log.slice(from).filter((l) => l.startsWith(UP));
  const calls = (db, name, from = 0) => db.log.slice(from).filter((l) => l.startsWith("POST /rest/v1/rpc/" + name)).length;
  const mineFiles = (db) => Object.keys(db.files).filter((k) => k.startsWith(UID + "/"));
  const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
  const EXIF = () => file("exif.jpg", "image/jpeg", img("exif.jpg"));           // EXIF date 2026-11-20: date filled, angle front
  const TIMEOUT = (ms) => `window.BM_PHOTO_TIMEOUT = ${ms};`;
  async function openUpload(p) {
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="upload"]'); await sleep(150);
  }
  async function pick(p, files) {
    await p.setInputFiles("input[data-files]", files);
    await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 });
    await sleep(100);
  }
  // every photo saved: the sheet closes by itself (no Done to tap) and the page has the 'Photos saved.' toast
  async function closesItself(p, label) {
    const ms = await until(async () => !(await p.$("dialog.pp-sheet[open]")), 8000);
    const toast = await p.evaluate(() => { const e = document.querySelector(".bm-toast.on"); return e ? e.textContent : ""; });
    ok(ms >= 0 && toast === "Photos saved.", "all saved, the sheet closes by itself with 'Photos saved.': " + label + " (" + (ms >= 0 ? "closed" : "still open") + ", toast " + JSON.stringify(toast) + ")");
    await sleep(150);
  }
  async function discard(p) {                                    // close the sheet without saving what's in it
    if (!(await p.$("dialog.pp-sheet[open]"))) return;
    await p.click('.pp-sheet [data-act="sclose"]'); await sleep(120);
    if (await p.$('[data-act="up-discard"]')) { await p.click('[data-act="up-discard"]'); await sleep(150); }
  }
  async function until(fn, ms = 8000, step = 100) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(step); } return -1; }
  const states = (p) => p.$$eval(".pp-ui", (x) => x.map((e) => e.className.replace("pp-ui ", "")));
  const status = (p) => text(p, ".pp-up");
  const rpcBodies = (p, name) => { const out = []; p.on("request", (r) => { if (r.url().includes("/rest/v1/rpc/" + name)) { try { out.push(JSON.parse(r.postData() || "{}")); } catch (e) {} } }); return out; };

  // ---------- test images, made by the browser's own encoders, and metadata spliced in (F3 fixtures) ----------
  const base = await (async () => {
    const pg = await b.newPage();
    const out = await pg.evaluate(async () => {
      const draw = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
        x.fillStyle = "#e7ebf8"; x.fillRect(0, 0, w, h); x.fillStyle = "#6e5eae"; x.fillRect(0, 0, Math.round(w / 2), Math.round(h / 3)); x.fillStyle = "#1d1b2e"; x.fillRect(Math.round(w / 2), Math.round(h / 2), Math.round(w / 3), Math.round(h / 4)); return c; };
      const enc = (c, t, q) => new Promise((r) => c.toBlob(async (bl) => r(Array.from(new Uint8Array(await bl.arrayBuffer()))), t, q));
      return { png: await enc(draw(300, 400), "image/png"), webp: await enc(draw(300, 400), "image/webp", 0.9), jpeg: await enc(draw(300, 400), "image/jpeg", 0.9),
        land: await enc(draw(40, 20), "image/jpeg", 0.95), smallPng: await enc(draw(60, 80), "image/png"), smallWebp: await enc(draw(60, 80), "image/webp", 0.9) };
    });
    await pg.close();
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Buffer.from(v)]));
  })();
  const zlib = require("zlib");
  // a TIFF (little-endian) with IFD0 { Make, Model, Orientation, Exif IFD, GPS IFD }, the Exif IFD { DateTimeOriginal,
  // OffsetTimeOriginal } and a GPS IFD (latitude and longitude)
  function tiffBlock({ orientation = 1, date = "2026:11:20 08:15:30", offset = null, gps = true, make = "Apple", model = "iPhone" } = {}) {
    const ifds = [];                                      // [{ entries: [[tag, type, count, valueBuf]] }]
    const ascii = (s) => Buffer.from(s + "\0", "latin1");
    const rat = (pairs) => { const b = Buffer.alloc(pairs.length * 8); pairs.forEach(([n, d], i) => { b.writeUInt32LE(n, i * 8); b.writeUInt32LE(d, i * 8 + 4); }); return b; };
    const short = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
    const ifd0 = [[0x010F, 2, make.length + 1, ascii(make)], [0x0110, 2, model.length + 1, ascii(model)], [0x0112, 3, 1, short(orientation)], [0x8769, 4, 1, null]];
    if (gps) ifd0.push([0x8825, 4, 1, null]);
    const exif = [[0x9003, 2, 20, ascii(date)]];
    if (offset) exif.push([0x9011, 2, 7, ascii(offset)]);
    const gpsIfd = [[0x0001, 2, 2, ascii("N")], [0x0002, 5, 3, rat([[51, 1], [30, 1], [2615, 100]])], [0x0003, 2, 2, ascii("W")], [0x0004, 5, 3, rat([[0, 1], [7, 1], [3966, 100]])]];
    ifds.push(ifd0, exif); if (gps) ifds.push(gpsIfd);
    // layout: header (8) | each IFD (2 + 12n + 4) followed by its out-of-line values
    const size = (e) => 2 + e.length * 12 + 4 + e.reduce((s, x) => s + (x[3] && x[3].length > 4 ? x[3].length + (x[3].length % 2) : 0), 0);
    const at = []; let off = 8; ifds.forEach((e) => { at.push(off); off += size(e); });
    const buf = Buffer.alloc(off); buf.write("II", 0, "latin1"); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(8, 4);
    ifds.forEach((e, k) => {
      let p = at[k], extra = p + 2 + e.length * 12 + 4;
      buf.writeUInt16LE(e.length, p); p += 2;
      e.sort((a, b2) => a[0] - b2[0]).forEach(([tag, type, count, val]) => {
        buf.writeUInt16LE(tag, p); buf.writeUInt16LE(type, p + 2); buf.writeUInt32LE(count, p + 4);
        if (val === null) buf.writeUInt32LE(tag === 0x8769 ? at[1] : at[2], p + 8);
        else if (val.length <= 4) val.copy(buf, p + 8);
        else { buf.writeUInt32LE(extra, p + 8); val.copy(buf, extra); extra += val.length + (val.length % 2); }
        p += 12;
      });
      buf.writeUInt32LE(0, p);
    });
    return buf;
  }
  const seg = (marker, body) => { const h = Buffer.alloc(4); h.writeUInt16BE(marker, 0); h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
  function jpegWith(jpg, opts) {                          // SOI + APP1 Exif + APP1 XMP + APP13 IPTC + the rest of the encoder's JPEG
    const exif = seg(0xFFE1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiffBlock(opts)]));
    const xmp = seg(0xFFE1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description exif:GPSLatitude=\"51,30.4N\" tiff:Make=\"Apple\"/></x:xmpmeta>", "latin1"));
    const iptc = seg(0xFFED, Buffer.concat([Buffer.from("Photoshop 3.0\0", "latin1"), Buffer.from("8BIM\x04\x04\0\0\0\0\0\x0c\x1c\x02\x5a\0\x06London", "latin1")]));
    return Buffer.concat([jpg.slice(0, 2), exif, xmp, iptc, jpg.slice(2)]);
  }
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, "latin1"), data]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([l, td, c]); };
  function pngWith(png) {                                 // eXIf and tEXt chunks right after IHDR
    const ihdrEnd = 8 + 25;
    return Buffer.concat([png.slice(0, ihdrEnd), chunk("eXIf", tiffBlock({ offset: "+02:00" })), chunk("tEXt", Buffer.from("Author\0Apple iPhone http://ns.adobe.com/xap/1.0/", "latin1")), png.slice(ihdrEnd)]);
  }
  function webpWith(webp, w, h) {                         // the encoder's chunks (its own VP8X dropped) in an extended (VP8X) file with an EXIF chunk
    const parts = []; let o = 12;
    while (o + 8 <= webp.length) { const n = webp.readUInt32LE(o + 4), end = o + 8 + n + (n % 2); parts.push([webp.slice(o, o + 4).toString("latin1"), webp.slice(o, end)]); o = end; }
    const inner = Buffer.concat(parts.filter(([t]) => t !== "VP8X").map(([, c]) => c)), vp8x = Buffer.alloc(10), has = (t) => parts.some(([x]) => x === t);
    vp8x[0] = 0x08 | (has("ICCP") ? 0x20 : 0) | (has("ALPH") || has("VP8L") ? 0x10 : 0);   // EXIF, plus ICC and alpha when the encoder wrote them
    vp8x.writeUIntLE(w - 1, 4, 3); vp8x.writeUIntLE(h - 1, 7, 3);
    const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiffBlock({ offset: "+02:00" })]);
    const pad = (c) => (c.length % 2 ? Buffer.concat([c, Buffer.alloc(1)]) : c);
    const body = Buffer.concat([Buffer.from("WEBP", "latin1"), Buffer.from("VP8X", "latin1"), (() => { const l = Buffer.alloc(4); l.writeUInt32LE(10); return l; })(), vp8x, inner,
      Buffer.from("EXIF", "latin1"), (() => { const l = Buffer.alloc(4); l.writeUInt32LE(exif.length); return l; })(), pad(exif)]);
    const riff = Buffer.alloc(8); riff.write("RIFF", 0, "latin1"); riff.writeUInt32LE(body.length, 4);
    return Buffer.concat([riff, body]);
  }
  const MARKS = ["Exif\0\0", "http://ns.adobe.com/xap/1.0/", "Photoshop 3.0", "Apple", "iPhone"];
  const marksIn = (buf) => MARKS.filter((m) => buf.indexOf(Buffer.from(m, "latin1")) >= 0);
  function jpegSize(buf) {                                // decoded size from the frame header
    let o = 2;
    while (o < buf.length) { const mk = buf.readUInt16BE(o), len = buf.readUInt16BE(o + 2); if (mk >= 0xFFC0 && mk <= 0xFFC3) return { h: buf.readUInt16BE(o + 5), w: buf.readUInt16BE(o + 7) }; o += 2 + len; }
    return null;
  }
  function jpegSegments(buf) { const out = []; let o = 2; while (o + 4 <= buf.length) { const mk = buf.readUInt16BE(o); if (mk === 0xFFDA || (mk & 0xFF00) !== 0xFF00) break; out.push(mk); o += 2 + buf.readUInt16BE(o + 2); } return out; }
  function pngChunks(buf) { const out = []; let o = 8; while (o + 8 <= buf.length) { const l = buf.readUInt32BE(o); out.push(buf.slice(o + 4, o + 8).toString("latin1")); o += 12 + l; } return out; }

  console.log("10. Upload: picking (F2)");
  { const { ctx, p, db, errors } = await open(b, { path: "/progress-photos/" });
    const orders = { "PNG, WebP, JPEG": [file("a.png", "image/png", base.png), file("b.webp", "image/webp", base.webp), file("c.jpg", "image/jpeg", img("exif.jpg"))],
      "JPEG, PNG, WebP": [file("c.jpg", "image/jpeg", img("exif.jpg")), file("a.png", "image/png", base.png), file("b.webp", "image/webp", base.webp)] };
    for (const [label, files] of Object.entries(orders)) {
      const seen = [];
      for (let r = 0; r < 5; r++) {
        await openUpload(p); await pick(p, files);
        seen.push((await p.$$eval('.pp-up .pp-seg-s [aria-pressed="true"]', (x) => x.map((e) => e.textContent))).join(","));
        await discard(p);
      }
      ok(seen.every((s) => s === "Front,Side,Back"), "angles follow the pick order (Front, Side, Back) in 5 of 5 picks of " + label + " (" + seen.join(" | ") + ")");
    }
    // more than 3
    await openUpload(p);
    await pick(p, [file("1.jpg", "image/jpeg", img("fig0.jpg")), file("2.jpg", "image/jpeg", img("fig1.jpg")), file("3.jpg", "image/jpeg", img("fig2.jpg")), file("4.jpg", "image/jpeg", img("exif.jpg"))]);
    const note = await text(p, '.pp-sheet p.ms-note[role="status"]');
    ok((await p.$$(".pp-ui")).length === 3 && /^You picked 4 photos\. Only the first 3 were added: one front, one side and one back per date\.$/.test(note), "picking 4 photos keeps 3 and says so: " + note);
    await discard(p);
    // a HEIC this browser can't open, and a text file named .jpg: flagged when picked, never uploaded
    const n0 = Object.keys(db.files).length, u0 = db.log.length;
    await openUpload(p);
    await pick(p, [file("x.heic", "image/heic", Buffer.from("ftypheic not really a photo")), file("note.jpg", "image/jpeg", Buffer.from("hello, I am text")), EXIF()]);
    const st = await states(p), lis = await p.$$eval(".pp-ui", (x) => x.map((e) => e.textContent.replace(/\s+/g, " ")));
    ok(st[0] === "unsupported" && /This browser can’t open HEIC photos\. On iPhone, choose the photo from Photos in Safari \(it’s converted automatically\), or save it as a JPEG first\./.test(lis[0]),
      "a HEIC file is flagged when picked, with the HEIC message (" + lis[0] + ")");
    ok(st[1] === "unsupported" && /This file couldn’t be opened as a photo\. Use a JPEG or PNG\./.test(lis[1]), "a text file named .jpg is flagged when picked: couldn’t be opened as a photo");
    const rm = await p.$$eval(".pp-ui", (x) => x.map((e) => { const b2 = e.querySelector('[data-act="up-remove"]'); return b2 ? b2.getAttribute("aria-label") : null; }));
    ok(rm[0] === "Remove photo 1" && rm[1] === "Remove photo 2" && rm[2] === "Remove photo 3", "each unsaved photo has a Remove button (aria-label 'Remove photo N'): " + rm.join(", "));
    const rmBox = await p.$eval('.pp-ui [data-act="up-remove"]', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    ok(rmBox[1] >= 48 && rmBox[0] >= 48, "Remove is at least 48px (" + rmBox.map(Math.round).join("x") + ")");
    ok(!(await p.$('.pp-ui.unsupported input[name="up-date"]')) && !(await p.$('.pp-ui.unsupported [data-act="up-angle"]')), "an unsupported photo has no angle or date to fill in");
    await p.click('[data-act="up-save"]');
    await until(async () => (await states(p)).includes("saved"));
    const up = uploads(db, u0);
    ok(Object.keys(db.files).length === n0 + 2 && up.length === 2 && (await states(p)).join() === "unsupported,unsupported,saved", "Save uploads only the photo that opened (2 files: full and thumbnail); the flagged ones send nothing (" + up.length + " uploads)");
    await p.click('[data-act="up-remove"][data-i="1"]'); await sleep(150);
    ok((await p.$$(".pp-ui")).length === 2 && !(await p.$('.pp-ui.saved [data-act="up-remove"]')), "Remove takes a photo out of the list; a saved photo has no Remove");
    await p.click('[data-act="up-remove"][data-i="0"]'); await sleep(150);
    await p.click('.pp-sheet [data-act="sclose"]'); await sleep(150);
    await openUpload(p); await pick(p, [file("x.heic", "image/heic", Buffer.from("x"))]);
    await p.click('[data-act="up-remove"][data-i="0"]'); await sleep(150);
    ok(!(await p.$(".pp-ui")) && /^Choose photos/.test(await text(p, ".pp-pick")) && /JPEG or PNG from your camera roll\. On iPhone, HEIC photos are converted automatically\./.test(await text(p, ".pp-sheet")),
      "removing the last photo shows the empty picker again, with 'JPEG or PNG from your camera roll. On iPhone, HEIC photos are converted automatically.'");
    await discard(p);
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("11. Upload: one atomic save, and what each failure says (F2, F7)");
  { const { ctx, p, db, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    const s0 = db.tables.progress_photo_sessions.length, f0 = Object.keys(db.files).length;
    db.failNext["rpc/save_progress_photo"] = 1;
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(db.tables.progress_photo_sessions.length === s0 && Object.keys(db.files).length === f0 && await p.isVisible('[data-act="up-retry"]'),
      "the save call fails (500): no new date row, no file left behind, and the photo shows Retry (" + (await status(p)) + ")");
    await p.click('[data-act="up-retry"]'); await until(async () => (await states(p))[0] === "saved");
    const nov = db.tables.progress_photo_sessions.find((s) => s.taken_on === "2026-11-20"), row = nov && db.tables.progress_photos.find((x) => x.session_id === nov.id);
    ok(row && db.files[row.path] && db.files[row.thumb_path] && /^[0-9a-f-]{36}_front\.jpg$/.test(row.path.slice(UID.length + 1)) && row.thumb_path === row.path.replace(/\.jpg$/, "_t.jpg"),
      "Retry saves it: a date row and its photo in one call, files at <uid>/<uuid>_front.jpg and _t.jpg (" + (row ? row.path.slice(UID.length + 1) : "none") + ")");
    await discard(p);
    await p.reload(); await sleep(2200);
    const ids = await p.$$eval(".pp-th", (x) => x.map((e) => e.dataset.id));
    ok(ids.length === db.tables.progress_photo_sessions.length && ids.every((id) => db.tables.progress_photos.some((x) => x.session_id === id)), "after a reload the timeline has no date without a photo (" + ids.length + " dates)");
    // each failure class, one at a time
    const tries = [
      ["413 from Storage", () => { db.failNext["storage-upload"] = { count: 1, status: 413, body: { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" } }; }, /^Didn’t upload\. This photo is too large to save\.$/],
      ["the date limit (photo_session_limit)", () => { db.failNext["rpc/save_progress_photo"] = { count: 1, status: 400, body: { code: "P0001", message: "You have reached the limit of photo dates", hint: "photo_session_limit" } }; }, /^Didn’t upload\. You’ve reached the limit of 1,100 photo dates\. Delete some older dates to add new ones\.$/],
      ["the storage limit (photo_storage_limit)", () => { db.failNext["rpc/save_progress_photo"] = { count: 1, status: 400, body: { code: "P0001", message: "Photo storage is full", hint: "photo_storage_limit" } }; }, /^Didn’t upload\. Your photo storage is full\. Delete some photos to add new ones\.$/],
      ["a future date (photo_future_date)", () => { db.failNext["rpc/save_progress_photo"] = { count: 1, status: 400, body: { code: "P0001", message: "That date is in the future", hint: "photo_future_date" } }; }, /^Didn’t upload\. Pick a date up to today\.$/],
      ["an unknown server error", () => { db.failNext["rpc/save_progress_photo"] = { count: 1, status: 500, body: { code: "XX000", message: "Simulated failure" } }; }, /^Didn’t upload\. Couldn’t save this photo\. Try again\.$/],
    ];
    for (const [label, arm, want] of tries) {
      const f1 = mineFiles(db).length;
      await openUpload(p); await pick(p, [file("d.jpg", "image/jpeg", img("fig0.jpg"))]);
      await p.fill("input[name=up-date]", iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
      arm(); await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
      const msg = await text(p, ".pp-ust");
      ok(want.test(msg) && mineFiles(db).length === f1, label + ": '" + msg + "', nothing left in Storage");
      await discard(p);
    }
    // offline: the browser reports offline and every request to the project fails at the network
    await ctx.setOffline(true);
    const cut = (r) => r.abort("internetdisconnected");
    await ctx.route(STG + "/**", cut);
    await openUpload(p); await pick(p, [file("d.jpg", "image/jpeg", img("fig0.jpg"))]);
    await p.fill("input[name=up-date]", iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    const u2 = uploads(db).length, c2 = calls(db, "save_progress_photo");
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(/^Didn’t upload\. You’re offline\. Check your connection and retry\.$/.test(await text(p, ".pp-ust")), "offline: 'You’re offline. Check your connection and retry.'");
    ok(uploads(db).length === u2 && calls(db, "save_progress_photo") === c2, "offline: nothing reached Storage or the database");
    await discard(p); await ctx.unroute(STG + "/**", cut); await ctx.setOffline(false); await sleep(300);
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // a photo saved for the same date and angle by another device: refused, never replaced silently
    const { ctx, p, db } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    const other = { id: "ph-other", user_id: UID, session_id: "s-other", angle: "front", path: UID + "/other_front.jpg", thumb_path: UID + "/other_front_t.jpg", mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null };
    db.tables.progress_photo_sessions.push({ id: "s-other", user_id: UID, taken_on: "2026-11-20" }); db.tables.progress_photos.push(Object.assign({}, other));
    db.files[other.path] = { type: "image/jpeg", body: img("fig1.jpg") }; db.files[other.thumb_path] = { type: "image/jpeg", body: img("fig1.jpg") };
    const f0 = mineFiles(db).length;
    await openUpload(p); await pick(p, [EXIF()]);
    ok(!(await p.$("input[name=up-rep]")), "this page doesn't know about the other device's photo yet (no Replace box)");
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(/^Didn’t upload\. A front photo for Nov 20 is already saved \(maybe from another device\)\. Tick Replace to swap it\.$/.test(await text(p, ".pp-ust")) && await p.isVisible("input[name=up-rep]"),
      "photo_exists: 'A front photo for Nov 20 is already saved (maybe from another device). Tick Replace to swap it.', and the Replace box shows");
    ok(db.tables.progress_photos.find((x) => x.id === "ph-other").path === other.path && mineFiles(db).length === f0 && db.files[other.path], "the other device's photo and files are untouched; this attempt's files are gone");
    await p.check("input[name=up-rep]"); await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
    await sleep(300); await db.idle();
    const now = db.tables.progress_photos.filter((x) => x.session_id === "s-other" && x.angle === "front");
    ok(now.length === 1 && now[0].path !== other.path && !db.files[other.path] && !db.files[other.thumb_path] && db.files[now[0].path], "Replace ticked: one row with the new photo; the replaced files are removed");
    ok(!(await p.$("input[name=up-rep]")), "after saving over an existing photo with Replace ticked, no Replace box is left in the list");
    await ctx.close(); }

  console.log("12. Upload: membership and storage refusals (F2, F1 invite screen)");
  { const { ctx, p, db, errors } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    // still a member, but Storage refuses with the generic row-rule 403: the second photo_usage says the account is full
    db.usageSeq = [{ sessions: 3, files: 10, bytes: 1000, limits: LIM }, { sessions: 3, files: 10000, bytes: 1000, limits: LIM }];
    db.failNext["storage-upload"] = { count: 1, status: 403, body: { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" } };
    await openUpload(p); await pick(p, [EXIF()]);
    const l0 = db.log.length;
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(/^Didn’t upload\. Your photo storage is full\. Delete some photos to add new ones\.$/.test(await text(p, ".pp-ust")), "a 403 from Storage while still a member and at the file limit: 'Your photo storage is full. Delete some photos to add new ones.'");
    ok(calls(db, "photo_usage", l0) === 2 && calls(db, "member_me", l0) === 1 && calls(db, "save_progress_photo", l0) === 0,
      "it asked photo_usage twice (before, and again after the refusal), member_me once (asked again, not cached), and never sent the save call");
    await discard(p);
    // the preflight: already at the file limit, nothing is uploaded
    db.usageSeq = [{ sessions: 3, files: 10000, bytes: 1000, limits: LIM }];
    const l1 = db.log.length;
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(/Your photo storage is full/.test(await text(p, ".pp-ust")) && uploads(db, l1).length === 0, "photo_usage at the file limit before the first upload: the limit copy, and 0 upload requests");
    await discard(p);
    db.usageSeq = [{ sessions: 1100, files: 10, bytes: 1000, limits: LIM }];
    const l2 = db.log.length;
    await openUpload(p); await pick(p, [file("d.jpg", "image/jpeg", img("fig0.jpg"))]);
    await p.fill("input[name=up-date]", iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed");
    ok(/You’ve reached the limit of 1,100 photo dates/.test(await text(p, ".pp-ust")) && uploads(db, l2).length === 0, "at the date limit, a photo for a new date is stopped before upload with the date-limit copy");
    await discard(p);
    db.usageSeq = null;
    // the save call refused by the row rules, and member_me now says no: the invite screen
    db.failNext["rpc/save_progress_photo"] = { count: 1, status: 403, body: { code: "42501", message: 'new row violates row-level security policy for table "progress_photo_sessions"' } };
    db.failNext["rpc/member_me"] = { count: 1, status: 200, body: { member: false, tester: false } };
    const seen = []; p.on("console", () => {});
    await openUpload(p); await pick(p, [file("d.jpg", "image/jpeg", img("fig0.jpg"))]);
    await p.fill("input[name=up-date]", iso(9)); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(100);
    await p.click('[data-act="up-save"]'); await until(async () => !!(await p.$(".mb-invite")));
    const inv = await text(p, "#photos");
    ok(await p.isVisible(".mb-card") && /Members beta/.test(inv) && !(await p.$("dialog.pp-sheet[open]")) && !/Check your connection/.test(inv + (await text(p, "body"))),
      "a 403 on the save call when member_me says not a member: the invite screen, the sheet closed, never 'Check your connection'");
    ok(!/Add photos/.test(inv), "the invite screen offers no upload");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // revoked mid-session: Storage refuses and member_me says no
    const { ctx, p, db } = await open(b, Object.assign({ path: "/progress-photos/" }, PHOTOS));
    await openUpload(p); await pick(p, [EXIF()]);
    db.member = false;
    await p.click('[data-act="up-save"]'); await until(async () => !!(await p.$(".mb-invite")));
    ok(await p.isVisible(".mb-invite") && !/Check your connection/.test(await text(p, "body")), "a member revoked mid-session (Storage refuses, member_me says no) lands on the invite screen");
    await ctx.close(); }

  console.log("13. Upload: timeouts, Stop, and files after a timeout (F2)");
  const E = { path: "/progress-photos/", init: TIMEOUT(2000) };
  { // timed out before the save call, with Storage storing the file and answering too late
    const db = seed(); db.delay["storage-upload"] = { ms: 5000, count: 1, mode: "store-then-respond" };
    const { ctx, p, errors } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    const t0 = Date.now(); await p.click('[data-act="up-save"]');
    await until(async () => (await states(p))[0] === "failed", 6000, 50);
    const took = Date.now() - t0, first = uploads(db)[0].slice(UP.length).replace(/\?.*$/, "");
    ok(took < 3000 && await p.isVisible('[data-act="up-retry"]') && /^Didn’t upload\. This is taking too long\. Check your connection and retry\.$/.test(await text(p, ".pp-ust")),
      "a stalled upload fails within 3 s with Retry and 'This is taking too long. Check your connection and retry.' (" + took + " ms)");
    await p.click('[data-act="up-retry"]'); await sleep(8000);
    await p.evaluate((u) => localStorage.removeItem("bm.photos.reconciled." + u), UID); await p.reload(); await sleep(2500); await db.idle();
    const rows = db.tables.progress_photos;
    ok(calls(db, "save_progress_photo") === 1, "the timed-out attempt never sent its save call: exactly one reached the database");
    ok(rows.length === 1 && mineFiles(db).sort().join() === [rows[0].path, rows[0].thumb_path].sort().join(), "Storage holds exactly the Retry's two files (" + mineFiles(db).length + ")");
    ok(!db.files[first] && first !== rows[0].path, "the timed-out attempt's file, stored after the browser gave up, was removed");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // closing while it uploads: asks, and Stop cancels it
    const db = seed(); db.delay["storage-upload"] = { ms: 5000, count: 1, mode: "store-then-respond" };
    const { ctx, p } = await open(b, { db, path: "/progress-photos/" });
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await sleep(400);
    await p.click('.pp-sheet [data-act="sclose"]'); await sleep(150);
    const ask = await text(p, ".pp-sheet .ms-ask p");
    ok(ask === "Stop uploading? The photo being saved now will be cancelled." && await p.isVisible('[data-act="up-stop"]') && /Keep uploading/.test(await text(p, '[data-act="up-go"]')),
      "closing while a photo uploads asks: '" + ask + "' (Stop / Keep uploading)");
    await p.keyboard.press("Escape"); await sleep(100);
    ok(await p.isVisible("dialog.pp-sheet[open]"), "Esc asks too, and the sheet stays open until you choose");
    await p.click('[data-act="up-stop"]'); await sleep(300);
    ok(!(await p.$("dialog.pp-sheet[open]")), "Stop closes the sheet (it can always be closed)");
    await sleep(6000); await db.idle();
    ok(calls(db, "save_progress_photo") === 0 && mineFiles(db).length === 0, "the stopped photo never sent its save call, and its stored file was removed");
    await ctx.close(); }
  { // timed out after the save call was sent; it committed and answered late
    const db = seed(); db.delay["rpc/save_progress_photo"] = { ms: 5000, count: 1, mode: "commit-then-respond" };
    const { ctx, p } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => /saved|failed/.test((await states(p))[0]), 9000);
    const rows = db.tables.progress_photos.filter((x) => x.angle === "front");
    ok((await states(p))[0] === "saved" && rows.length === 1 && db.files[rows[0].path] && db.files[rows[0].thumb_path], "the save call committed but answered after the timeout: the re-read finds it, the photo is Saved (not Retry), one row, its files kept");
    await ctx.close(); }
  { // timed out after the save call was sent; it commits only later
    const db = seed(); db.delay["rpc/save_progress_photo"] = { ms: 5000, count: 1, mode: "respond-late" };
    const { ctx, p } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    const t0 = Date.now(); await p.click('[data-act="up-save"]');
    const sawChecking = await until(async () => /Checking whether it saved…/.test(await text(p, ".pp-ust")), 4000, 50);
    await until(async () => (await states(p))[0] === "failed", 5000);
    ok(sawChecking > 0 && await p.isVisible('[data-act="up-retry"]'), "the save call sent but no answer: 'Checking whether it saved…', then Retry");
    await sleep(Math.max(0, 8000 - (Date.now() - t0))); await db.idle();
    ok(!db.log.some((l) => l.startsWith("DELETE /storage/v1/object/progress-photos")), "after the save call was sent, the page never deletes its files (no DELETE to Storage)");
    const rows = db.tables.progress_photos;
    ok(rows.length === 1 && rows.every((r) => db.files[r.path] && db.files[r.thumb_path]), "the late commit's row has both of its files");
    const u1 = uploads(db).length;
    await p.click('[data-act="up-retry"]'); await until(async () => (await states(p))[0] === "saved");
    ok((await states(p))[0] === "saved" && uploads(db).length === u1 && db.tables.progress_photos.length === 1, "Retry finds the late commit: Saved, no new upload, exactly one row");
    await ctx.close(); }
  { // the late commit races an early Retry
    const db = seed(); db.delay["rpc/save_progress_photo"] = { ms: 5000, count: 1, mode: "respond-late" };
    const { ctx, p, errors } = await open(b, Object.assign({ db }, E));
    const bodies = rpcBodies(p, "save_progress_photo");
    await openUpload(p); await pick(p, [EXIF()]);
    const t0 = Date.now(); await p.click('[data-act="up-save"]');
    await until(async () => (await states(p))[0] === "failed", 6000, 50);
    const at = Date.now() - t0; await p.click('[data-act="up-retry"]');
    await sleep(10000); await db.idle();
    const rows = db.tables.progress_photos.filter((x) => x.angle === "front");
    ok(at < 5000 && rows.length === 1 && db.files[rows[0].path] && db.files[rows[0].thumb_path], "Retry before the late commit: exactly one row, and its files exist (Retry at " + at + " ms)");
    ok(db.tables.progress_photos.every((r) => db.files[r.path] && db.files[r.thumb_path]), "no row names a missing file");
    ok(bodies.length === 2 && bodies[1].p_prior_paths.length === 1 && bodies[1].p_prior_paths[0] === bodies[0].p_path && bodies[1].p_replace === false, "the Retry's save call carries the first attempt's path in p_prior_paths (and no Replace)");
    // the late attempt's files are unreferenced; once they're over an hour old the reconcile removes them
    const used = new Set(rows.flatMap((r) => [r.path, r.thumb_path]));
    const loose = mineFiles(db).filter((k) => !used.has(k));
    loose.forEach((k) => { db.files[k].created_at = new Date(Date.now() - 2 * 3600000).toISOString(); });
    await p.evaluate((u) => localStorage.removeItem("bm.photos.reconciled." + u), UID); await p.reload(); await sleep(2500); await db.idle();
    ok(loose.length === 2 && mineFiles(db).every((k) => used.has(k)), "after a reconcile (the leftovers made 2 h old) no unreferenced file remains (" + loose.length + " removed)");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // a stalled network after the save call: the re-read and the Retry's first read each give up in time too
    const db = seed(); db.delay["rpc/save_progress_photo"] = { ms: 5000, count: 1, mode: "respond-late" };
    const { ctx, p, errors } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    db.delay.progress_photo_sessions = { ms: 20000, count: 1 };        // the re-read after the timeout hangs
    const t0 = Date.now(); await p.click('[data-act="up-save"]');
    await until(async () => (await states(p))[0] === "failed", 12000, 100);
    const took = Date.now() - t0;
    ok(took < 8000 && await p.isVisible('[data-act="up-retry"]') && /^Didn’t upload\. This is taking too long\. Check your connection and retry\.$/.test(await text(p, ".pp-ust")),
      "the save call timed out and the check that follows hangs too: the photo still ends with Retry and the timeout copy, not 'Checking whether it saved…' for good (" + took + " ms)");
    await sleep(Math.max(0, 6000 - (Date.now() - t0)));               // the first attempt has committed meanwhile
    db.delay.progress_photo_sessions = { ms: 20000, count: 1 };        // Retry's first read (did it save after all?) hangs
    const t1 = Date.now(); await p.click('[data-act="up-retry"]');
    await until(async () => (await states(p))[0] === "failed", 12000, 100);
    const took2 = Date.now() - t1;
    ok(took2 < 5000 && /This is taking too long/.test(await text(p, ".pp-ust")), "Retry's check for a late save hangs: it fails with the timeout copy in time, never 'Uploading…' for good (" + took2 + " ms)");
    const u1 = uploads(db).length;
    await p.click('[data-act="up-retry"]'); await until(async () => (await states(p))[0] === "saved");
    ok((await states(p))[0] === "saved" && uploads(db).length === u1 && db.tables.progress_photos.length === 1 && !db.log.some((l) => l.startsWith("DELETE /storage/v1/object/progress-photos")),
      "once the network answers, Retry finds the late save: Saved, no new upload, one row, nothing deleted");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // the usage check before the first upload hangs: the batch stops with the timeout copy, and Retry goes through
    const db = seed();
    const { ctx, p, errors } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    db.delay["rpc/photo_usage"] = { ms: 20000, count: 1 };
    const t0 = Date.now(); await p.click('[data-act="up-save"]');
    await until(async () => (await states(p))[0] === "failed", 12000, 100);
    const took = Date.now() - t0;
    ok(took < 5000 && /^Didn’t upload\. This is taking too long\. Check your connection and retry\.$/.test(await text(p, ".pp-ust")) && uploads(db).length === 0,
      "photo_usage doesn't answer: the photo fails within the timeout with Retry and the timeout copy, nothing uploaded, never 'Saving…' for good (" + took + " ms)");
    await p.click('[data-act="up-retry"]'); await until(async () => (await states(p))[0] === "saved");
    ok((await states(p))[0] === "saved" && db.tables.progress_photos.length === 1, "Retry, with the network back: saved");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // cancelling an upload never aborts the page's other requests
    const db = seed({ sessions: [[D30, "s1"]], photos: [["s1", "front", "fig0.jpg"]] }); db.delay["storage-upload"] = { ms: 5000, count: 1, mode: "store-then-respond" };
    const { ctx, p } = await open(b, Object.assign({ db }, E));
    const failedReq = [], signs = [];
    p.on("requestfailed", (r) => failedReq.push(r.method() + " " + new URL(r.url()).pathname));
    p.on("response", (r) => { if (r.url().includes("/storage/v1/object/sign/progress-photos")) signs.push(r.status()); });
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await sleep(500);
    const res = await p.evaluate(async (path) => {                // a signing request through the shared client, while the upload is stuck
      const c = await window.BMAuth.client(); await new Promise((r) => setTimeout(r, 1800));
      const r = await c.storage.from("progress-photos").createSignedUrls([path], 600); return { ok: !r.error && !!(r.data && r.data[0] && r.data[0].signedUrl) };
    }, UID + "/s1_front_t.jpg");
    await until(async () => (await states(p))[0] === "failed", 4000);
    ok(res.ok && signs.length >= 1 && signs.every((s) => s === 200), "a signing request on the shared client during the stalled upload (and its timeout) completes with 200");
    ok(failedReq.length === 1 && failedReq[0].startsWith("POST /storage/v1/object/progress-photos/" + UID + "/"), "the only request that failed is the upload's own (" + failedReq.join(", ") + ")");
    await ctx.close(); }
  { // removing the timed-out attempt's files fails: they wait in localStorage and go on the next load
    const db = seed(); db.delay["storage-upload"] = { ms: 5000, count: 1, mode: "store-then-respond" };
    const { ctx, p } = await open(b, Object.assign({ db }, E));
    await openUpload(p); await pick(p, [EXIF()]);
    db.failNext["storage-delete"] = 3;   // F8: a remove is tried 3 times (again after 1 s, then 3 s) before it's queued
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed", 6000); await sleep(4400);
    const planned = uploads(db).map((l) => l.slice(UP.length - UID.length - 1 + UID.length + 1)).map((x) => x.replace(/\?.*$/, ""));
    const q = await p.evaluate((u) => JSON.parse(localStorage.getItem("bm.photos.pendingRemove." + u) || "[]"), UID);
    const full = uploads(db)[0].slice(UP.length).replace(/\?.*$/, ""), thumb = full.replace(/\.jpg$/, "_t.jpg");
    ok(q.length === 2 && q.includes(full) && q.includes(thumb), "the removal failed: the attempt's two planned paths are queued in bm.photos.pendingRemove.<uid> (" + q.length + ")");
    await sleep(5000); await db.idle();
    ok(!!db.files[full], "(the stalled file is in Storage meanwhile)");
    await p.reload(); await sleep(2500); await db.idle();
    const q2 = await p.evaluate((u) => localStorage.getItem("bm.photos.pendingRemove." + u), UID);
    ok(q2 === null && !db.files[full] && planned.length >= 1, "the next load removes them and clears the key");
    await ctx.close(); }

  console.log("14. Upload: memory, two devices, consent (F2, F7)");
  { const spy = `(() => { const n = window.__bmSpy = { close: 0, create: 0, revoke: 0 };
      if (window.ImageBitmap) { const c = ImageBitmap.prototype.close; ImageBitmap.prototype.close = function () { n.close++; return c.call(this); }; }
      const cr = URL.createObjectURL, rv = URL.revokeObjectURL; URL.createObjectURL = function (o) { n.create++; return cr.call(URL, o); }; URL.revokeObjectURL = function (u) { n.revoke++; return rv.call(URL, u); }; })();`;
    const { ctx, p, db } = await open(b, { path: "/progress-photos/", init: spy });
    await openUpload(p); await pick(p, [file("a.jpg", "image/jpeg", img("exif.jpg")), file("b.jpg", "image/jpeg", img("exif.jpg")), file("c.png", "image/png", base.png)]);
    await p.fill(".pp-ui:nth-child(3) input[name=up-date]", "2026-11-20"); await p.dispatchEvent(".pp-ui:nth-child(3) input[name=up-date]", "change"); await sleep(100);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p)).every((s) => s === "saved"), 12000);
    await closesItself(p, "3 photos");
    const n = await p.evaluate(() => window.__bmSpy);
    ok(db.tables.progress_photos.length === 3 && n.close >= 3, "uploading 3 photos closes their decoded bitmaps (ImageBitmap.close called " + n.close + " times)");
    ok(!(await p.$("dialog.pp-sheet[open]")) && n.revoke >= n.create, "after the sheet closes every object URL is revoked (created " + n.create + ", revoked " + n.revoke + ")");
    await ctx.close(); }
  { // the camera's shots: every object URL it made is revoked (a shot taken again, a partly failed save, the save itself)
    const spy = `(() => { const n = window.__bmSpy = { create: 0, revoke: 0 }; const cr = URL.createObjectURL, rv = URL.revokeObjectURL;
      URL.createObjectURL = function (o) { n.create++; return cr.call(URL, o); }; URL.revokeObjectURL = function (u) { n.revoke++; return rv.call(URL, u); }; })();`;
    const { ctx, p, db, errors } = await open(b, { path: "/progress-photos/", init: spy });
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(2500);
    await p.evaluate(() => { localStorage.setItem("bm.photo.timer", "0"); window.BMCamera._state().timer = 0; });
    const shoot = async () => { await p.click('[data-a="shutter"]'); await until(async () => !!(await p.$('[data-a="use"]')), 4000, 100); await p.click('[data-a="use"]'); await sleep(800); };
    await shoot();                                                                  // front
    await shoot();                                                                  // side (the next angle)
    for (let i = 0; i < 3 && !/Front/.test(await text(p, '[data-a="angle"]')); i++) { await p.click('[data-a="angle"]'); await sleep(100); }
    await shoot();                                                                  // front again: replaces the first front shot
    db.failNext["storage-upload"] = { count: 1, status: 413, body: { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" } };
    await p.click('[data-a="save"]'); await until(async () => !!(await p.$(".cam-note")), 8000);
    await p.click('[data-a="save"]'); await until(async () => !(await p.$(".cam")), 8000); await sleep(300);
    const n = await p.evaluate(() => window.__bmSpy);
    ok(db.tables.progress_photos.length === 2 && n.create >= 3 && n.revoke >= n.create, "camera: 3 shots (one taken again), a save that half failed, then saved: every object URL is revoked (created " + n.create + ", revoked " + n.revoke + ")");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // two devices save the same date and angle at the same moment
    const db = seed();
    const A1 = await open(b, { db, path: "/progress-photos/" }), A2 = await open(b, { db, path: "/progress-photos/" });
    for (const x of [A1, A2]) { await openUpload(x.p); await pick(x.p, [EXIF()]); }
    await Promise.all([A1.p.click('[data-act="up-save"]'), A2.p.click('[data-act="up-save"]')]);
    await until(async () => { const a = (await states(A1.p))[0], c = (await states(A2.p))[0]; return /saved|failed/.test(a) && /saved|failed/.test(c); }, 10000);
    const s1 = (await states(A1.p))[0], s2 = (await states(A2.p))[0], win = s1 === "saved" ? A1 : A2, lose = win === A1 ? A2 : A1;
    const rows = db.tables.progress_photos.filter((x) => x.angle === "front"), ups = uploads(db).map((l) => l.slice(UP.length).replace(/\?.*$/, ""));
    const winPaths = rows[0] ? [rows[0].path, rows[0].thumb_path] : [], losePaths = ups.filter((x) => !winPaths.includes(x));
    ok([s1, s2].sort().join() === "failed,saved" && rows.length === 1, "two devices, same date and angle, Save at the same moment: exactly one row (" + s1 + " / " + s2 + ")");
    ok(/A front photo for Nov 20 is already saved \(maybe from another device\)\. Tick Replace to swap it\./.test(await text(lose.p, ".pp-ust")) && await lose.p.isVisible("input[name=up-rep]"), "the other one says it's already saved, with the Replace box");
    ok(winPaths.every((k) => db.files[k]) && losePaths.length === 2 && losePaths.every((k) => !db.files[k]), "the winning photo's two files stay; the other's two uploaded files are gone");
    await lose.p.check("input[name=up-rep]"); await lose.p.click('[data-act="up-save"]'); await until(async () => (await states(lose.p))[0] === "saved");
    const after = db.tables.progress_photos.filter((x) => x.angle === "front");
    ok(after.length === 1 && !winPaths.includes(after[0].path) && winPaths.every((k) => !db.files[k]) && db.files[after[0].path], "ticking Replace on the other: one row with its photo, and the replaced photo's files are removed");
    for (const x of [A1, A2]) { await discard(x.p); await x.p.reload(); await sleep(2200); }
    const shown = await Promise.all([A1, A2].map((x) => x.p.$eval(".pp-viewer .pp-img", (i) => i.dataset.path)));
    ok(shown[0] === shown[1] && shown[0] === after[0].path, "after a reload both show the same photo");
    await A1.ctx.close(); await A2.ctx.close(); }
  { // consent withdrawn elsewhere: the database refuses the save; the photo consent sheet, then an automatic retry
    const db = F.makeDb({ consent: false, tables: { photo_consents: [{ user_id: UID, version: "2027-01-a" }], health_consents: [{ user_id: UID, version: "2027-01-a" }], profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] } });
    const { ctx, p } = await open(b, { db, path: "/progress-photos/" });
    db.tables.health_consents = [];
    // BMAuth.photoConsent is F10's consent sheet; until it lands this stands in for 'tick the box, Continue'
    await p.evaluate(() => { window.__asked = 0; window.BMAuth.photoConsent = () => { window.__asked++; return window.BMAuth.client().then((c) => c.from("health_consents").insert({ version: "2027-01-a" })).then((r) => !r.error); }; });
    const bodies = rpcBodies(p, "save_progress_photo");
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved", 10000);
    const rows = db.tables.progress_photos, first = bodies[0] || {};
    ok((await p.evaluate(() => window.__asked)) === 1 && bodies.length === 2, "consent_required on the save call: the photo consent sheet is asked for once, then the save retries by itself");
    ok(rows.length === 1 && rows[0].path === bodies[1].p_path && !db.files[first.p_path] && !db.files[first.p_thumb_path] && (await states(p))[0] === "saved", "the refused attempt's two files are removed, and the retry saves the photo");
    await ctx.close(); }

  { // agreeing doesn't help (the database still says consent_required): asked once, then it stops, never a loop of uploads
    // (consent is current when the page loads, so F10's check before Upload passes; it's withdrawn before the save)
    const db = F.makeDb({ consent: false, tables: { photo_consents: [{ user_id: UID, version: F.POLICY_VERSION }], health_consents: [{ user_id: UID, version: F.POLICY_VERSION }], profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] } });
    const { ctx, p } = await open(b, { db, path: "/progress-photos/" });
    db.tables.health_consents = [];
    await p.evaluate(() => { window.__asked = 0; window.BMAuth.photoConsent = () => { window.__asked++; return Promise.resolve(true); }; });
    await openUpload(p); await pick(p, [EXIF()]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "failed", 10000);
    await sleep(3000); await db.idle();
    const asked = await p.evaluate(() => window.__asked), n = calls(db, "save_progress_photo");
    ok((await states(p))[0] === "failed" && asked === 1 && n === 2 && /^Didn’t upload\. Couldn’t save this photo\. Try again\.$/.test(await text(p, ".pp-ust")) && mineFiles(db).length === 0,
      "consent_required again right after agreeing: the sheet is asked for once, 2 save calls in all, then 'Couldn’t save this photo. Try again.' and no files left (asked " + asked + ", " + n + " save calls)");
    await p.click('[data-act="up-retry"]'); await until(async () => (await p.evaluate(() => window.__asked)) === 2, 6000); await until(async () => (await states(p))[0] === "failed", 10000);
    ok((await p.evaluate(() => window.__asked)) === 2 && calls(db, "save_progress_photo") === 4, "a Retry asks once more (asked 2 times, 4 save calls)");
    await ctx.close(); }

  console.log("15. Sessions and angles on the client (F7)");
  { const db = seed(PHOTOS), hour = 3600000;
    db.tables.progress_photo_sessions.push({ id: "s-old-empty", user_id: UID, taken_on: iso(400), created_at: new Date(Date.now() - 2 * hour).toISOString() },
      { id: "s-new-empty", user_id: UID, taken_on: iso(401), created_at: new Date(Date.now() - 10 * 60000).toISOString() });
    const { ctx, p, errors } = await open(b, { db, path: "/progress-photos/" });
    await db.idle();
    const ids = await p.$$eval(".pp-th", (x) => x.map((e) => e.dataset.id));
    ok(!ids.includes("s-old-empty") && !ids.includes("s-new-empty") && ids.length === 3, "dates with no photo are never shown (" + ids.join(", ") + ")");
    ok(!db.tables.progress_photo_sessions.some((s) => s.id === "s-old-empty") && db.tables.progress_photo_sessions.some((s) => s.id === "s-new-empty"), "an empty date over an hour old is deleted after load; a newer one is left alone");
    // add a missing angle
    await p.click('[data-act="pick"][data-id="s2"]'); await sleep(300); await p.click('[data-act="angle"][data-v="side"]'); await sleep(200);
    await p.click('[data-act="add-angle"]'); await sleep(200);
    const want = "For " + (await p.evaluate((d) => window.BMProfile.day(window.BMBody.parseDay(d)), iso(D30))) + ".";
    ok((await text(p, "#pp-sheet-t")) === "Add side photo" && (await text(p, ".pp-sheet > .ms-note, .pp-sheet .ms-note")).startsWith(want), "'Add side photo' opens a sheet titled 'Add side photo' with the date it adds to (" + want + ")");
    const bodies = rpcBodies(p, "save_progress_photo");
    await pick(p, [file("s.jpg", "image/jpeg", img("fig1.jpg"))]);
    ok((await text(p, '[data-act="up-save"]')) === "Save photo", "its button says 'Save photo'");
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
    ok(bodies.length === 1 && bodies[0].p_replace === false && bodies[0].p_angle === "side" && bodies[0].p_taken_on === iso(D30), "it saves with p_replace false (adding never replaces)");
    await closesItself(p, "Add side photo");
    // the menu's Replace
    await p.click('[data-act="pick"][data-id="s3"]'); await sleep(300); await p.click('[data-act="angle"][data-v="front"]'); await sleep(200);
    const old = Object.assign({}, db.tables.progress_photos.find((x) => x.session_id === "s3" && x.angle === "front"));
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-replace"]'); await sleep(150); await p.click('[data-act="rep-upload"]'); await sleep(150);
    ok((await text(p, "#pp-sheet-t")) === "Replace front photo", "the menu's Replace keeps its 'Replace front photo' title (a photo exists)");
    await pick(p, [file("r.jpg", "image/jpeg", img("fig2.jpg"))]);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
    const now = db.tables.progress_photos.find((x) => x.session_id === "s3" && x.angle === "front");
    ok(bodies.length === 2 && bodies[1].p_replace === true && now.path !== old.path && !db.files[old.path] && !db.files[old.thumb_path], "the menu's Replace sends p_replace true and replaces the photo (old files removed)");
    await closesItself(p, "the menu's Replace");
    // delete through delete_progress_photos: the paths it returns are removed, even ones this page didn't know about
    const s1f = db.tables.progress_photos.find((x) => x.session_id === "s1" && x.angle === "front");
    s1f.mask_path = UID + "/s1_front_m.png"; db.files[s1f.mask_path] = { type: "image/png", body: img("fig0.jpg") };
    await p.click('[data-act="pick"][data-id="s1"]'); await sleep(300); await p.click('[data-act="angle"][data-v="front"]'); await sleep(200);
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-del-photo"]'); await sleep(150); await p.click('[data-act="del-yes"]'); await sleep(800);
    ok(db.log.some((l) => l.startsWith("POST /rest/v1/rpc/delete_progress_photos")) && !db.files[s1f.path] && !db.files[s1f.thumb_path] && !db.files[s1f.mask_path] && db.tables.progress_photo_sessions.some((s) => s.id === "s1"),
      "Delete goes through delete_progress_photos and removes exactly the files it returns (a mask this page didn't know about too); the date keeps its side photo");
    // the date's future-date guard
    db.failNext.progress_photo_sessions = { count: 1, status: 400, body: { code: "P0001", message: "That date is in the future", hint: "photo_future_date" } };
    await p.click('[data-act="menu"]'); await sleep(150); await p.click('[data-act="m-date"]'); await sleep(150);
    await p.fill("input[name=pp-date]", iso(100)); await p.dispatchEvent("input[name=pp-date]", "change"); await p.click('[data-act="date-save"]'); await sleep(500);
    ok((await text(p, ".pp-sheet .pf-err")) === "Pick a date up to today.", "Edit date refused by the database's future-date guard: 'Pick a date up to today.'");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("16. Location and camera data are removed; the capture time is kept (F3)");
  { const { ctx, p, db, errors } = await open(b, { path: "/progress-photos/" });
    const bodies = rpcBodies(p, "save_progress_photo");
    const fx = [
      ["JPEG (40x20 pixels, Orientation 6, GPS, Make, Model, XMP, IPTC, offset +02:00)", file("gps.jpg", "image/jpeg", jpegWith(base.land, { orientation: 6, offset: "+02:00" }))],
      ["PNG (eXIf and tEXt chunks)", file("meta.png", "image/png", pngWith(base.smallPng))],
      ["WebP (EXIF chunk)", file("meta.webp", "image/webp", webpWith(base.smallWebp, 60, 80))],
    ];
    const ANG = ["front", "side", "back"];
    for (let i = 0; i < fx.length; i++) {
      const [label, f] = fx[i];
      ok(marksIn(f.buffer).length >= 3, "(fixture " + label + " carries " + marksIn(f.buffer).map((m) => JSON.stringify(m.replace(/\0/g, ""))).join(", ") + ")");
      await openUpload(p); await pick(p, [f]);
      if (i) { await p.fill("input[name=up-date]", "2026-11-20"); await p.dispatchEvent("input[name=up-date]", "change"); await sleep(80); await p.click(`[data-act="up-angle"][data-v="${ANG[i]}"]`); await sleep(80); }
      await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
      const body = bodies[bodies.length - 1], full = db.files[body.p_path], thumb = db.files[body.p_thumb_path];
      const left = full && thumb ? [...marksIn(full.body), ...marksIn(thumb.body)] : ["(not saved)"];
      ok(full && thumb && !left.length, label + ": the stored photo and thumbnail have no Exif, XMP or IPTC block, and no 'Apple' or 'iPhone'" + (left.length ? " (found " + left.join(", ") + ")" : ""));
      if (i === 0) {
        const s = jpegSize(full.body), t = jpegSize(thumb.body);
        ok(s && s.h > s.w && t && t.h > t.w, "a photo encoded 40x20 with Orientation 6 is stored upright, taller than wide (" + (s ? s.w + "x" + s.h : "?") + ", thumbnail " + (t ? t.w + "x" + t.h : "?") + ")");
        ok(new Date(body.p_captured_at).toISOString() === "2026-11-20T06:15:30.000Z" && body.p_taken_on === "2026-11-20", "with OffsetTimeOriginal +02:00, captured_at is the exact instant (" + body.p_captured_at + " = 06:15:30Z) and the date is Nov 20");
      }
      await closesItself(p, "metadata: " + label);
    }
    // the silhouette's outline (a mask) is canvas output too
    const mask = await p.evaluate(async () => {
      await new Promise((r, j) => { const s = document.createElement("script"); s.src = "/assets/js/photo-silhouette.js"; s.onload = r; s.onerror = j; document.head.appendChild(s); });
      const c = document.createElement("canvas"); c.width = 30; c.height = 40; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(5, 5, 20, 30);
      return Array.from(new Uint8Array(await (await window.BMSilhouette.toBlob(c)).arrayBuffer()));
    });
    const mc = pngChunks(Buffer.from(mask));
    ok(mc[0] === "IHDR" && !mc.includes("tEXt") && !mc.includes("eXIf") && !mc.includes("iTXt") && !mc.includes("zTXt"), "the outline PNG has no text or eXIf chunks (" + mc.join(",") + ")");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // the camera: a failure shows the page's own message for it; today's angle is replaced on purpose; the stored capture has no metadata block
    const { ctx, p, db, errors } = await open(b, { path: "/progress-photos/", sessions: [[0, "st"]], photos: [["st", "front", "fig0.jpg"]] });
    const bodies = rpcBodies(p, "save_progress_photo");
    await p.click('[data-act="add"]'); await sleep(150); await p.click('[data-act="camera"]'); await sleep(2500);
    await p.evaluate(() => { localStorage.setItem("bm.photo.timer", "0"); window.BMCamera._state().timer = 0; });
    for (let i = 0; i < 3 && !/Front/.test(await text(p, '[data-a="angle"]')); i++) { await p.click('[data-a="angle"]'); await sleep(100); }
    await p.click('[data-a="shutter"]'); await sleep(900); await p.click('[data-a="use"]'); await sleep(1200);
    db.failNext["storage-upload"] = { count: 1, status: 413, body: { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" } };
    await p.click('[data-a="save"]'); await until(async () => !!(await p.$(".cam-note")), 8000);
    const note = await text(p, ".cam-note");
    ok(note === "Front: This photo is too large to save." && await p.isVisible(".cam"), "a camera save that fails shows the page's message for that failure, per angle: '" + note + "'");
    await p.click('[data-a="save"]'); await until(async () => !(await p.$(".cam")), 8000); await sleep(300); await db.idle();
    const row = db.tables.progress_photos.find((x) => x.session_id === "st" && x.angle === "front"), last = bodies[bodies.length - 1] || {};
    ok(row && row.source === "camera" && last.p_replace === true && !db.files[UID + "/st_front.jpg"], "saving today's front again from the camera sends p_replace true and replaces it (old files removed)");
    const segs = row && db.files[row.path] ? jpegSegments(db.files[row.path].body) : [0];
    ok(row && !segs.includes(0xFFE1) && !segs.includes(0xFFED) && !marksIn(db.files[row.path].body).length, "the stored camera capture has no APP1 (Exif or XMP) or APP13 block (" + segs.map((x) => x.toString(16)).join(",") + ")");
    ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  for (const [tz, want] of [["America/Los_Angeles", "2026-11-20T16:15:30.000Z"], ["Asia/Tokyo", "2026-11-19T23:15:30.000Z"]]) {
    const { ctx, p } = await open(b, { path: "/progress-photos/", ctxOpts: { timezoneId: tz } });
    const bodies = rpcBodies(p, "save_progress_photo");
    await openUpload(p); await pick(p, [file("local.jpg", "image/jpeg", jpegWith(base.land, { offset: null, gps: false }))]);
    const date = await p.inputValue("input[name=up-date]");
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
    const body = bodies[0] || {};
    ok(body.p_captured_at && new Date(body.p_captured_at).toISOString() === want && body.p_taken_on === "2026-11-20" && date === "2026-11-20",
      "no EXIF offset, device in " + tz + ": captured_at is 08:15:30 local time as UTC (" + body.p_captured_at + "), the date taken stays Nov 20");
    // the same photo with OffsetTimeOriginal +02:00: the exact instant whatever the device's own zone
    await closesItself(p, "no EXIF offset, " + tz);
    await openUpload(p); await pick(p, [file("offset.jpg", "image/jpeg", jpegWith(base.land, { offset: "+02:00", gps: false }))]);
    await p.click('[data-act="up-angle"][data-v="side"]'); await sleep(80);
    await p.click('[data-act="up-save"]'); await until(async () => (await states(p))[0] === "saved");
    const body2 = bodies[1] || {};
    ok(body2.p_captured_at && new Date(body2.p_captured_at).toISOString() === "2026-11-20T06:15:30.000Z" && body2.p_taken_on === "2026-11-20",
      "with OffsetTimeOriginal +02:00, device in " + tz + ": captured_at is the exact instant 06:15:30Z (" + body2.p_captured_at + "), the date taken stays Nov 20");
    await ctx.close();
  }

  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
