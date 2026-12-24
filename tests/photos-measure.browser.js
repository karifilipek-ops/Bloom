// The measurements sheet (F9): every reading through the shared pager, left and right readings on one day, a save
// refused for lack of health consent (kept, asked, then saved), the CSV export, and focus across re-renders.
//   BASE=http://localhost:8765 node tests/photos-measure.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok, sleep = H.sleep, iso = H.iso;
const INTRO = () => { if (!sessionStorage.getItem("msPrefs")) { localStorage.setItem("bm.measure.v1", JSON.stringify({ intro: true, side: "right", unit: "in" })); sessionStorage.setItem("msPrefs", "1"); } };
const OPEN = { path: "/profile/?open=measurements", init: INTRO, wait: 3000 };
const gets = (db) => db.log.filter((l) => l.startsWith("GET /rest/v1/body_measurements?"));
const dayOf = (p, d) => p.evaluate((x) => window.BMProfile.day(window.BMBody.parseDay(x)), d);
const until = async (fn, ms) => { const end = Date.now() + (ms || 5000); while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
// a stand-in for X6's health sheet (BMAuth.healthConsent is X6's, not in auth.js yet; this suite checks how the sheet's answer
// is used, and its check names say "with a stand-in health sheet" until the consent tests can use the real one)
async function healthSheet(p) {
  await p.addScriptTag({ url: H.BASE + "/assets/js/legal.js" });
  await p.evaluate(() => {
    window.__hc = 0;
    window.BMAuth.healthConsent = function () {
      window.__hc++;
      return new Promise((res) => {
        const d = document.createElement("dialog"); d.className = "hc-test";
        d.innerHTML = '<p>Health data</p><button type="button" data-x="no">Not now</button><button type="button" data-x="yes">I agree</button>';
        document.body.appendChild(d); d.showModal();
        d.addEventListener("click", async (e) => {
          const b = e.target.closest("button"); if (!b) return;
          let yes = false;
          if (b.dataset.x === "yes") {
            const c = await window.BMAuth.client();
            const r = await c.from("health_consents").upsert({ user_id: window.BMAuth.user().id, version: window.BMLegal.POLICY_VERSION, consented_at: new Date().toISOString() }, { onConflict: "user_id" });
            yes = !r.error;
          }
          d.close(); d.remove(); res(yes);
        });
      });
    };
  });
}

// In-app browsers (Instagram, TikTok) ignore a[download] on a blob. inAppInit fakes one: it records every anchor click
// that would download (a[download]), and, by mode, removes navigator.share ("none"), or stubs it to resolve ("ok") or
// reject with an AbortError ("abort"), recording each file it was given.
const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0 (iPhone14,5; iOS 17_0)";
const IN_APP_LINE = "Open this page in Safari or Chrome to download.";
const inAppInit = (mode) => `(() => {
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

(async () => {
  const b = await chromium.launch();

  console.log("Paging: 1,300 readings, several per date, at max-rows 500");
  { const K = [["waist", "navel", null], ["hips", "widest", null], ["chest", "nipple_line", null], ["arm", "mid_relaxed", "right"], ["arm", "mid_relaxed", "left"], ["thigh", "mid_relaxed", "right"]];
    const ms = []; for (let i = 0; i < 1300; i++) { const [kind, method, side] = K[i % 6], k = Math.floor(i / 6) + 1; ms.push({ id: "m" + String((i * 7919) % 100000).padStart(5, "0"), kind, method, side, measured_on: iso(k), value: +(30 + (i % 6) + k / 1000).toFixed(1), unit: "in" }); }
    const db = H.seed({ ms, dbOpts: { maxRows: 500 } });
    const ranges = [];
    const { ctx, p, errors } = await H.open(b, Object.assign({ db, init: INTRO }, { path: "/profile/", wait: 300 }));
    ctx.on("request", (r) => { if (/\/rest\/v1\/body_measurements\?/.test(r.url()) && r.method() === "GET") ranges.push(r.headers()["range"] || ""); });
    await p.goto(H.BASE + "/profile/?open=measurements"); await sleep(3000);
    const d1 = await dayOf(p, iso(1));
    ok(await H.text(p, '[data-last="waist"]') === "Last: " + (30 + 1 / 1000).toFixed(1).replace(/\.0$/, "") + " in · " + d1, "paging: waist 'Last' is the newest reading (" + await H.text(p, '[data-last="waist"]') + ")");
    await p.click('[data-act="history"]'); await sleep(200);
    const hist = await p.$$eval(".ms-item small", (e) => e.map((x) => x.textContent));
    const want = { waist: 217, hips: 217, chest: 217, arm: 217, thigh: 216 };
    ok(hist.length === 5 && Object.values(want).every((n, i) => new RegExp("· " + n + " readings$").test(hist[i])), "paging: History counts every reading taken the same way (" + hist.join(" | ") + ")");
    await p.click('[data-act="detail"][data-k="arm"]'); await sleep(250);
    ok((await p.$$(".ms-ent li")).length === 433, "paging: the arm detail lists all 433 arm readings, both sides (" + (await p.$$(".ms-ent li")).length + ")");
    const g = gets(db).map(decodeURIComponent);
    ok(g.length === 4 && g.every((l) => /order=measured_on\.asc,id\.asc/.test(l) && /limit=1000/.test(l)) && g.slice(1).every((l) => /or=\(measured_on\.gt\.\d{4}-\d\d-\d\d,and\(measured_on\.eq\.\d{4}-\d\d-\d\d,id\.gt\.m\d{5}\)\)/.test(l)),
      "paging: BMFetchAll keyset pages (order=measured_on.asc,id.asc, then an or= cursor): " + g.length + " requests");
    ok(g.length > 0 && g.every((l) => !/offset=/.test(l)) && ranges.length === g.length && ranges.every((r) => r === ""), "paging: no request uses offset or a Range header");
    ok(!errors.length, "paging: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Both sides on one day (D37-A)");
  { const ms = [[20, "right", 15.5], [10, "right", 15.2], [20, "left", 14], [10, "left", 14.2]].map(([o, side, value]) => ({ kind: "arm", method: "mid_relaxed", side, measured_on: iso(o), value, unit: "in" }));
    const { ctx, p, db, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    await p.fill("#ms-in-arm", "15"); await p.click(".ms-save"); await until(async () => /^Saved /.test(await H.text(p, ".ms-status")));
    await p.click('[data-act="choose"]'); await p.check('input[name="ms-side"][value="left"]'); await p.click('.ms-sheet button.pf-log[data-act="back"]'); await sleep(150);
    const lt = await H.text(p, '[data-last="arm"]'), d10 = await dayOf(p, iso(10));
    ok(lt === "Last: 14.2 in · " + d10, "both sides: with a right reading today, the left field shows the left side's last reading, not 'Saving replaces it' (" + lt + ")");
    await p.fill("#ms-in-arm", "14.5"); await p.click(".ms-save"); await until(async () => /^Saved /.test(await H.text(p, ".ms-status")));
    const today = db.tables.body_measurements.filter((r) => r.kind === "arm" && r.measured_on === iso(0));
    ok(today.length === 2 && +today.find((r) => r.side === "right").value === 15 && +today.find((r) => r.side === "left").value === 14.5, "both sides: right then left arm on the same date both exist in the database");
    ok(await H.text(p, '[data-last="arm"]') === "Saved for this date: 14.5 in. Saving replaces it.", "both sides: the same side on the same date says 'Saving replaces it'");
    const post = db.log.filter((l) => l.startsWith("POST /rest/v1/body_measurements")).map((l) => new URL("http://x" + l.split(" ")[1]).searchParams.get("on_conflict"));
    ok(post.length === 2 && post.every((c) => c === "user_id,kind,side,measured_on"), "both sides: the upsert's on_conflict is 'user_id,kind,side,measured_on' (" + post.join(" | ") + ")");
    await p.click('[data-act="history"]'); await p.click('[data-act="detail"][data-k="arm"]'); await sleep(200);
    const dToday = await dayOf(p, iso(0));
    const ents = await p.$$eval(".ms-ent li", (ls) => ls.map((l) => l.textContent.replace(/\s+/g, " ")));
    ok(ents.filter((x) => x.startsWith(dToday)).length === 2 && ents.some((x) => /15 in/.test(x) && x.startsWith(dToday)) && ents.some((x) => /14\.5 in/.test(x) && x.startsWith(dToday)), "both sides: without a reload, History lists both of today's readings");
    const lab = await p.$eval(".ms-chart svg", (s) => s.getAttribute("aria-label")), dots = (await p.$$(".ms-chart circle")).length;
    ok(dots === 3 && /between 14 and 14\.5 in$/.test(lab), "both sides: the detail chart uses the selected side only (left: " + dots + " points, " + lab + ")");
    ok(!errors.length, "both sides: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Same side, another method, same date (F9.3)");
  { const ms = [{ kind: "arm", method: "flexed", side: "right", measured_on: iso(0), value: 16, unit: "in" }, { kind: "arm", method: "mid_relaxed", side: "left", measured_on: iso(4), value: 14.1, unit: "in" }];
    const { ctx, p, db, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    const lt = await H.text(p, '[data-last="arm"]');
    ok(lt === "This date already has an upper arm reading taken a different way. Saving replaces it.", "another method: a right arm reading taken another way today still says 'Saving replaces it' on the right side (" + lt + ")");
    await p.click('[data-act="choose"]'); await p.check('input[name="ms-side"][value="left"]'); await p.click('.ms-sheet button.pf-log[data-act="back"]');
    await until(async () => /^Last: /.test(await H.text(p, '[data-last="arm"]')));
    ok(await H.text(p, '[data-last="arm"]') === "Last: 14.1 in · " + await dayOf(p, iso(4)), "another method: the left side shows its own last reading, not the right side's (" + await H.text(p, '[data-last="arm"]') + ")");
    await p.click('[data-act="choose"]'); await p.check('input[name="ms-side"][value="right"]'); await p.click('.ms-sheet button.pf-log[data-act="back"]');
    await p.fill("#ms-in-arm", "15.5"); await p.click(".ms-save"); await until(async () => /^Saved /.test(await H.text(p, ".ms-status")));
    const right = db.tables.body_measurements.filter((r) => r.kind === "arm" && r.side === "right" && r.measured_on === iso(0));
    ok(right.length === 1 && right[0].method === "mid_relaxed" && +right[0].value === 15.5, "another method: saving the right arm replaces that reading (one right arm row today, mid_relaxed, 15.5)");
    ok(!errors.length, "another method: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Settings > Your data: Measurements & export (F9.8)");
  { const ms = [{ kind: "waist", method: "navel", measured_on: iso(9), value: 34.4, unit: "in" }];
    const { ctx, p, errors } = await H.open(b, { ms, path: "/profile/?view=settings", init: INTRO, wait: 300 });
    const row = '#profile button.mb-row[data-act="measure"]';
    ok(await until(async () => (await H.text(p, row + " .mb-rl")) === "Measurements & export"), "Settings: Your data has a 'Measurements & export' row");
    await p.click(row).catch(() => {});
    ok(await until(async () => await p.isVisible("dialog.ms-sheet[open] .ms-csv")), "Settings: 'Measurements & export' opens the measurements History, with Download CSV");
    ok(errors.length === 0, "Settings: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Health consent refused, then given");
  { const { ctx, p, db, errors } = await H.open(b, Object.assign({ dbOpts: { consent: false } }, OPEN));
    await healthSheet(p);
    const prof0 = db.tables.profiles.length;
    await p.fill("#ms-in-waist", "33.3"); await p.click(".ms-save");
    ok(await until(() => p.isVisible("dialog.hc-test[open]")), "consent, with a stand-in health sheet: a save refused with consent_required opens the health sheet");
    ok(!db.tables.body_measurements.length && await p.inputValue("#ms-in-waist") === "33.3", "consent, with a stand-in health sheet: nothing is written and the typed value stays in the input");
    const tappedNo = await p.click('dialog.hc-test [data-x="no"]', { timeout: 2000 }).then(() => true, () => false);
    await until(async () => (await H.text(p, ".ms-status")) === "Saving measurements to your account needs your OK first.", 3000);
    ok(tappedNo && await H.text(p, ".ms-status") === "Saving measurements to your account needs your OK first." && await p.inputValue("#ms-in-waist") === "33.3", "consent, with a stand-in health sheet: 'Not now' keeps the value, with 'Saving measurements to your account needs your OK first.'");
    ok(tappedNo && !db.tables.body_measurements.length && !db.tables.health_consents.length, "consent, with a stand-in health sheet: 'Not now' writes nothing");
    await p.click(".ms-save");
    ok(await until(() => p.isVisible("dialog.hc-test[open]")), "consent, with a stand-in health sheet: saving again asks again");
    const tappedYes = await p.click('dialog.hc-test [data-x="yes"]', { timeout: 2000 }).then(() => true, () => false);
    ok(tappedYes && await until(async () => db.tables.body_measurements.length === 1), "consent, with a stand-in health sheet: after 'I agree' the same save is retried automatically");
    const hc = db.tables.health_consents, w = db.tables.body_measurements[0];
    const ver = await p.evaluate(() => window.BMLegal.POLICY_VERSION);
    ok(hc.length === 1 && hc[0].version === ver && hc[0].user_id === H.UID, "consent, with a stand-in health sheet: 'I agree' leaves one health_consents row with BMLegal.POLICY_VERSION (" + ver + ")");
    ok(w && w.kind === "waist" && +w.value === 33.3 && w.measured_on === iso(0), "consent, with a stand-in health sheet: the waist row exists with the typed value");
    ok(db.tables.profiles.length === prof0 && !db.log.some((l) => /^(POST|PATCH) \/rest\/v1\/profiles/.test(l)), "consent, with a stand-in health sheet: no profiles row was created or changed");
    ok(await p.evaluate(() => window.__hc) === 2 && /^Saved waist for /.test(await H.text(p, ".ms-status")), "consent, with a stand-in health sheet: the sheet was asked once per save, and the save reports success");
    ok(!errors.length, "consent, with a stand-in health sheet: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("CSV export");
  { const ms = [{ kind: "waist", method: "navel", measured_on: iso(9), value: 34.4, unit: "in" },
      { kind: "arm", method: "mid_relaxed", side: "left", measured_on: iso(5), value: 37.6, unit: "cm" },
      { kind: "chest", method: "=HYPERLINK(\"x\")", measured_on: iso(3), value: 41, unit: "in" }];
    const { ctx, p, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    await p.click('[data-act="history"]'); await sleep(200);
    ok(await p.isVisible(".ms-csv") && await H.text(p, ".ms-csv") === "Download CSV", "CSV: History has a 'Download CSV' button");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click(".ms-csv")]);
    const name = dl.suggestedFilename();
    ok(name === "bodymath-measurements-" + iso(0) + ".csv", "CSV: the file is named bodymath-measurements-YYYY-MM-DD.csv (" + name + ")");
    const body = require("fs").readFileSync(await dl.path(), "utf8"), lines = body.split(/\r\n/).filter(Boolean);
    ok(lines[0] === "date,measurement,side,method,value,unit", "CSV: the header row is date, measurement, side, method, value, unit");
    ok(lines.length === 4 && lines[1] === iso(9) + ",waist,,navel,34.4,in" && lines[2] === iso(5) + ",arm,left,mid_relaxed,37.6,cm", "CSV: the rows equal the seeded readings, oldest first");
    ok(lines[3] === iso(3) + ",chest,,\"'=HYPERLINK(\"\"x\"\")\",41,in", "CSV: a cell starting with '=' is written with a leading apostrophe (" + lines[3] + ")");
    ok(!errors.length, "CSV: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Focus across re-renders");
  { const ms = [[14, 34.4], [7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const { ctx, p, db, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    await p.focus('[data-act="unit"][data-u="cm"]'); await p.keyboard.press("Enter"); await sleep(150);
    ok(await p.evaluate(() => { const a = document.activeElement; return a.matches('[data-act="unit"][data-u="cm"]') && a.getAttribute("aria-pressed") === "true"; }), "focus: after the 'cm' unit toggle, focus stays on the cm button (aria-pressed=true)");
    await p.focus('[data-act="help"][data-k="waist"]'); await p.keyboard.press("Enter"); await sleep(100);
    ok(await p.evaluate(() => document.activeElement.matches('[data-act="help"][data-k="waist"][aria-expanded="true"]')), "focus: the waist help toggle keeps focus when it opens");
    await p.click('[data-act="history"]'); await p.click('[data-act="detail"][data-k="waist"]'); await sleep(200);
    const id = db.tables.body_measurements.find((r) => r.measured_on === iso(14)).id;
    await p.focus('[data-act="edit"][data-id="' + id + '"]'); await p.keyboard.press("Enter"); await sleep(150);
    await p.fill("#ms-edit", "87"); await p.focus(".ms-editform button[type=submit]"); await p.keyboard.press("Enter");
    await until(async () => +db.tables.body_measurements.find((r) => r.id === id).value === 87);
    await sleep(200);
    ok(await p.evaluate((x) => document.activeElement.matches('[data-act="edit"][data-id="' + x + '"]'), id), "focus: after Edit > Save, focus returns to that row's Edit button");
    await p.focus('[data-act="del"][data-id="' + id + '"]'); await p.keyboard.press("Enter"); await sleep(100);
    await p.keyboard.press("Tab"); await p.keyboard.press("Enter"); await sleep(100);
    ok(await p.evaluate((x) => document.activeElement.matches('[data-act="del"][data-id="' + x + '"]'), id), "focus: Delete > Keep returns focus to that row's Delete button");
    ok(!errors.length, "focus: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("Focus walk: never BODY, the load never takes it, and closing gives it back to the page (F11)");
  { const ms = [[14, 34.4], [7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const { ctx, p, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    const act = () => p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, act: a.getAttribute("data-act") || "", id: a.id, inDialog: !!a.closest("dialog[open]") }; });
    const lost = [];
    const step = async (name, sel, want) => {
      await p.focus(sel); await p.keyboard.press("Enter"); await sleep(350);
      const a = await act(); if (a.tag === "BODY" || !want(a)) lost.push(name + " -> " + a.tag + " " + a.act + " " + a.id);
    };
    const heading = (a) => a.tag === "H2" && a.id === "ms-title" && a.inDialog;
    await step("Choose measurements", '[data-act="choose"]', heading);
    await step("Back", '.ms-sheet [data-act="back"]', heading);
    await step("History", '[data-act="history"]', heading);
    await step("a measurement", '[data-act="detail"][data-k="waist"]', heading);
    await step("Delete", '.ms-ent [data-act="del"]', (a) => a.act === "del-yes");
    await step("Delete > yes", '[data-act="del-yes"]', (a) => a.inDialog);
    await step("Back to History", '.ms-sheet [data-act="back"]', (a) => a.inDialog);
    await step("Back to the log", '.ms-sheet [data-act="back"]', heading);
    await p.fill("#ms-in-waist", "33.1");
    await step("Save", ".ms-save", (a) => a.inDialog);
    await until(async () => /^Saved /.test(await H.text(p, ".ms-status"))); await sleep(150);
    const saved = await act(); if (saved.tag === "BODY" || !saved.inDialog) lost.push("after saving -> " + saved.tag);
    ok(!lost.length, "focus walk: every action in the measurements sheet (Choose, Back, History, a measurement, Delete, Save) leaves focus in the sheet, never BODY " + JSON.stringify(lost));
    await p.keyboard.press("Escape"); await sleep(300);
    const closed = await act();
    ok(!(await p.$("dialog.ms-sheet[open]")) && closed.tag === "BUTTON" && closed.act === "measure", "focus walk: opened from a link, closing the sheet puts focus on the page's Measurements button, not BODY (" + closed.tag + " " + closed.act + ")");
    await p.focus('[data-act="measure"]'); await p.keyboard.press("Enter");
    await until(() => p.isVisible("dialog.ms-sheet[open] #ms-in-waist")); await sleep(200);
    await p.focus('.ms-sheet [data-act="close"]'); await p.keyboard.press("Enter"); await sleep(300);
    const back = await act();
    ok(!(await p.$("dialog.ms-sheet[open]")) && back.act === "measure", "focus walk: opened from the Measurements button, Close gives focus back to it (" + back.tag + " " + back.act + ")");
    ok(!errors.length, "focus walk: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // a slow load: the person moves to Close while it loads, and the load doesn't pull focus to the first field
    const ms = [[7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const db = H.seed({ ms }); db.delay["body_measurements"] = { ms: 2500, count: 1 };
    const { ctx, p, errors } = await H.open(b, Object.assign({ db, ms }, OPEN, { wait: 800 }));
    const loading = await p.evaluate(() => !document.querySelector("dialog.ms-sheet[open] #ms-in-waist"));
    await p.focus('.ms-sheet [data-act="close"]');
    await until(() => p.isVisible("dialog.ms-sheet[open] #ms-in-waist"), 6000); await sleep(200);
    const a = await p.evaluate(() => document.activeElement.getAttribute("data-act"));
    ok(loading && a === "close", "focus: a slow load doesn't take focus from Close, where the person moved while it loaded (still loading: " + loading + ", focus on " + a + ")");
    ok(!errors.length, "focus (slow load): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }
  { // a normal load (nothing moved): focus goes to the first field
    const ms = [[7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const db = H.seed({ ms }); db.delay["body_measurements"] = { ms: 1500, count: 1 };
    const { ctx, p } = await H.open(b, Object.assign({ db, ms }, OPEN, { wait: 3200 }));
    ok(await p.evaluate(() => document.activeElement.id === "ms-in-waist"), "focus: once loaded (nothing moved meanwhile), focus is on the first field");
    await ctx.close(); }

  console.log("The on-screen keyboard (iOS covers the page without resizing it): Save stays above it");
  { // a fake window.visualViewport that the test sizes: __vv({ height, offsetTop, scale }) fires its resize event
    const FAKE_VV = () => {
      const et = new EventTarget(), st = { height: null, offsetTop: 0, scale: 1 };
      const vv = { get height() { return st.height == null ? innerHeight : st.height; }, get width() { return innerWidth; }, get offsetTop() { return st.offsetTop; }, offsetLeft: 0, pageLeft: 0,
        get pageTop() { return scrollY + st.offsetTop; }, get scale() { return st.scale; }, onresize: null, onscroll: null,
        addEventListener: et.addEventListener.bind(et), removeEventListener: et.removeEventListener.bind(et), dispatchEvent: et.dispatchEvent.bind(et) };
      Object.defineProperty(window, "visualViewport", { configurable: true, get: () => vv });
      window.__vv = (o) => { Object.assign(st, o); et.dispatchEvent(new Event("resize")); };
    };
    const NO_VV = () => { Object.defineProperty(window, "visualViewport", { configurable: true, get: () => undefined }); };
    const ms = [[7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const V = { viewport: { width: 390, height: 844 } };
    // where Save is against the part of the screen the visual viewport shows, and the sheet's bottom edge
    const geo = (p) => p.evaluate(() => {
      const d = document.querySelector("dialog.ms-sheet[open]"), s = d && d.querySelector(".ms-save"); if (!s) return null;
      const vv = window.visualViewport, top = vv ? vv.offsetTop : 0, bottom = vv ? vv.offsetTop + vv.height : innerHeight;
      const r = s.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { kb: d.style.getPropertyValue("--ms-kb"), sheetBottom: Math.round(d.getBoundingClientRect().bottom), sheetTop: Math.round(d.getBoundingClientRect().top), save: [Math.round(r.top), Math.round(r.bottom)], shown: [top, bottom],
        inView: r.top >= top && r.bottom <= bottom && (h === s || s.contains(h)) };
    });
    const { ctx, p, errors } = await H.open(b, Object.assign({ ms }, OPEN, V, { init: "(" + FAKE_VV + ")(); (" + INTRO + ")();" }));
    const g0 = await geo(p);
    ok(g0 && g0.kb === "" && g0.sheetBottom === 844 && g0.inView, "keyboard: with the visual viewport the same as the layout viewport, nothing is set and the sheet sits on the screen's bottom edge [" + JSON.stringify(g0) + "]");
    await p.focus("#ms-in-waist");
    await p.evaluate(() => window.__vv({ height: 844 - 336 }));  await sleep(150);
    const g1 = await geo(p);
    ok(g1 && g1.kb === "336px" && g1.sheetBottom === 508 && g1.inView, "keyboard: a keyboard covering the bottom 336px lifts the sheet onto it and Save is fully in view and takes taps [" + JSON.stringify(g1) + "]");
    ok(g1 && g1.sheetTop >= 0, "keyboard: the lifted sheet still starts on screen (top " + (g1 && g1.sheetTop) + ")");
    await p.evaluate(() => window.__vv({ height: 844 - 336 - 40, offsetTop: 40 })); await sleep(150);
    const g2 = await geo(p);
    ok(g2 && g2.kb === "336px" && g2.inView, "keyboard: with the visual viewport scrolled down 40px, the inset stays the keyboard's and Save stays in view [" + JSON.stringify(g2) + "]");
    await p.evaluate(() => window.__vv({ height: 422, offsetTop: 100, scale: 2 })); await sleep(150);
    ok((await geo(p)).kb === "", "keyboard: pinch-zoomed (scale 2), nothing is set");
    await p.evaluate(() => window.__vv({ height: 844, offsetTop: 0, scale: 1 })); await sleep(150);
    const g3 = await geo(p);
    ok(g3 && g3.kb === "" && g3.sheetBottom === 844, "keyboard: once it goes away, the inset is removed and the sheet is back on the bottom edge [" + JSON.stringify(g3) + "]");
    await p.evaluate(() => window.__vv({ height: 500 })); await sleep(100);
    await p.keyboard.press("Escape"); await sleep(300);
    ok(await p.evaluate(() => document.querySelector("dialog.ms-sheet").style.getPropertyValue("--ms-kb") === ""), "keyboard: closing the sheet clears the inset");
    ok(!errors.length, "keyboard: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close();
    const o2 = await H.open(b, Object.assign({ ms }, OPEN, V, { init: "(" + NO_VV + ")(); (" + INTRO + ")();" }));
    const g4 = await geo(o2.p);
    ok(g4 && g4.kb === "" && g4.sheetBottom === 844 && g4.inView && !o2.errors.length, "keyboard: without window.visualViewport nothing is set, the sheet is where it was and nothing fails [" + JSON.stringify(g4) + "]" + (o2.errors.length ? " " + o2.errors.join("; ") : ""));
    await o2.ctx.close(); }

  console.log("Focus on name-only controls (side, choices, From/To, date)");
  { const ms = [[21, 34.6], [14, 34.4], [7, 34.1]].map(([o, value]) => ({ kind: "waist", method: "navel", measured_on: iso(o), value, unit: "in" }));
    const { ctx, p, db, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    const at = (sel) => p.evaluate((x) => document.activeElement.matches(x), sel);
    const what = () => p.evaluate(() => { const a = document.activeElement; return a.tagName + (a.name ? "[" + a.name + "=" + a.value + "]" : a.id ? "#" + a.id : ""); });
    // the date input: Enter submits the form, the save re-renders the sheet, focus stays on the date
    await p.fill("#ms-in-waist", "33.9"); await p.focus('input[name="ms-date"]'); await p.keyboard.press("Enter");
    await until(async () => /^Saved /.test(await H.text(p, ".ms-status"))); await sleep(100);
    ok(await at('input[name="ms-date"]'), "focus: Enter in the date field saves, and focus stays on the date field (" + await what() + ")");
    await p.click('[data-act="choose"]'); await sleep(150);
    await p.focus('input[name="ms-side"][value="right"]'); await p.keyboard.press("ArrowUp"); await sleep(150);
    ok(await at('input[name="ms-side"]:checked') && await at('input[name="ms-side"][value="left"]'), "focus: Choose view, ArrowUp from the 'right' side radio: focus is on the newly checked side radio (" + await what() + ")");
    await p.keyboard.press("ArrowDown"); await sleep(150);
    ok(await at('input[name="ms-side"][value="right"]:checked'), "focus: ArrowDown back: focus follows to the 'right' radio (" + await what() + ")");
    await p.focus('input[name="ms-pick"][value="hips"]'); const was = await p.isChecked('input[name="ms-pick"][value="hips"]');
    await p.keyboard.press("Space"); await sleep(150);
    ok(await at('input[name="ms-pick"][value="hips"]') && await p.isChecked('input[name="ms-pick"][value="hips"]') === !was, "focus: Space on a measurement checkbox toggles it and focus stays on it (" + await what() + ")");
    await p.click('.ms-sheet button.pf-log[data-act="back"]'); await sleep(150);
    await p.click('[data-act="history"]'); await p.click('[data-act="detail"][data-k="waist"]'); await sleep(200);
    await p.focus('select[name="ms-from"]'); await p.selectOption('select[name="ms-from"]', iso(14)); await sleep(150);
    ok(await at('select[name="ms-from"]') && await p.inputValue('select[name="ms-from"]') === iso(14), "focus: changing From keeps focus on the From select (" + await what() + ")");
    await p.focus('select[name="ms-to"]'); await p.selectOption('select[name="ms-to"]', iso(7)); await sleep(150);
    ok(await at('select[name="ms-to"]'), "focus: changing To keeps focus on the To select (" + await what() + ")");
    ok(db.tables.body_measurements.some((r) => r.measured_on === iso(0) && +r.value === 33.9), "focus: (the date-field save was written)");
    ok(!errors.length, "focus (name-only controls): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("CSV: every formula prefix");
  { const ms = [{ kind: "waist", method: "+SUM(1,1)", measured_on: iso(6), value: 34, unit: "in" },
      { kind: "hips", method: "-1+2", measured_on: iso(5), value: 40, unit: "in" },
      { kind: "chest", method: "@cmd", measured_on: iso(4), value: 41, unit: "in" },
      { kind: "thigh", method: "mid_relaxed", side: "right", measured_on: iso(3), value: "-15", unit: "in" },
      { kind: "arm", side: "left", method: "\t=HYPERLINK(1)", measured_on: iso(2), value: 15, unit: "in" }];
    const { ctx, p, errors } = await H.open(b, Object.assign({ ms }, OPEN));
    await p.click('[data-act="history"]'); await sleep(200);
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click(".ms-csv")]);
    const lines = require("fs").readFileSync(await dl.path(), "utf8").split(/\r\n/).filter(Boolean);
    ok(lines[1] === iso(6) + ",waist,,\"'+SUM(1,1)\",34,in", "CSV: a method cell starting with '+' gets a leading apostrophe (" + lines[1] + ")");
    ok(lines[2] === iso(5) + ",hips,,'-1+2,40,in", "CSV: a method cell starting with '-' gets a leading apostrophe (" + lines[2] + ")");
    ok(lines[3] === iso(4) + ",chest,,'@cmd,41,in", "CSV: a method cell starting with '@' gets a leading apostrophe (" + lines[3] + ")");
    ok(lines[4] === iso(3) + ",thigh,right,mid_relaxed,'-15,in", "CSV: a value cell starting with '-' gets a leading apostrophe (" + lines[4] + ")");
    ok(lines[5] === iso(2) + ",arm,left,'\t=HYPERLINK(1),15,in", "CSV: a cell starting with a tab gets a leading apostrophe (" + JSON.stringify(lines[5]) + ")");
    ok(!errors.length, "CSV (formula prefixes): no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  console.log("CSV in an in-app browser (Instagram): shared, or the sheet says to open it in Safari or Chrome");
  for (const mode of ["none", "ok", "abort"]) {
    const label = { none: "CSV, Instagram, no navigator.share", ok: "CSV, Instagram, share resolves", abort: "CSV, Instagram, share cancelled (AbortError)" }[mode];
    const ms = [{ kind: "waist", method: "navel", measured_on: iso(4), value: 34, unit: "in" }];
    const { ctx, p, errors } = await H.open(b, Object.assign({ ms, ctxOpts: { userAgent: IG_UA } }, OPEN, { init: "(" + INTRO + ")();" + inAppInit(mode) }));
    let downloads = 0; p.on("download", () => downloads++);
    await p.click('[data-act="history"]'); await sleep(200);
    await p.click(".ms-csv"); await sleep(600);
    const shared = await p.evaluate(() => window.__shared), clicks = await p.evaluate(() => window.__aclicks);
    const st = await p.$$eval("dialog.ms-sheet [role=status]", (n) => n.map((e) => e.textContent.trim()).filter(Boolean));
    ok(!downloads && !clicks.length, label + ": no a[download] click and no download (" + clicks.length + " clicks, " + downloads + " downloads)");
    if (mode === "none") ok(st.length === 1 && st[0] === IN_APP_LINE, label + ": a role=status line says '" + IN_APP_LINE + "' (" + st.join(" | ") + ")");
    if (mode === "ok") {
      const f = shared[0] && shared[0][0];
      ok(shared.length === 1 && shared[0].length === 1 && f.name === "bodymath-measurements-" + iso(0) + ".csv" && /^text\/csv/.test(f.type) && f.size > 0,
        label + ": navigator.share is called once with one file, bodymath-measurements-<today>.csv, text/csv (" + JSON.stringify(shared) + ")");
      ok(!st.length, label + ": no status line after a share that went through (" + st.join(" | ") + ")");
    }
    if (mode === "abort") ok(shared.length === 1 && !st.length, label + ": navigator.share was called, and no status line claims a download (" + st.join(" | ") + ")");
    ok(!st.some((x) => /ready|downloaded/i.test(x)), label + ": nothing says the file is ready");
    ok(!errors.length, label + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
    await ctx.close(); }

  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
