// Tests for assets/js/weight-validate.js (the one weight rule) and the copy of its bounds that auth.js keeps for pages
// without it. Run: node tests/weight-validate.test.js   (no installs needed)
"use strict";
const fs = require("fs"), path = require("path");
const V = require("../assets/js/weight-validate.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }

console.log("1. validWeight: per-unit bounds on the rounded value");
{
  const lb = [[44.0, true], [43.9, false], [43.96, true], [1499.9, true], [1499.94, true], [1499.96, false], [1500, false], [0.04, false], [180, true]];
  lb.forEach(([v, want]) => ok(V.validWeight(v, "lb") === want, `lb ${v} -> ${want}`));
  const kg = [[20, true], [19.9, false], [19.96, true], [700, true], [700.04, true], [700.1, false], [0.04, false], [80.5, true]];
  kg.forEach(([v, want]) => ok(V.validWeight(v, "kg") === want, `kg ${v} -> ${want}`));
  ok([["st", 180], ["", 180], [undefined, 180]].every(([u, v]) => V.validWeight(v, u) === false), "any other unit: false");
  ok([NaN, Infinity, -1, "180", null, undefined].every((v) => V.validWeight(v, "lb") === false), "non-numbers, NaN, Infinity and negatives: false");
  ok(V.round1(1499.96) === 1500 && V.round1(80.44) === 80.4, "round1 rounds to one decimal");
}

console.log("2. parseWeight: one decimal mark, dot or comma");
{
  const good = [["80,5", 80.5], ["80.5", 80.5], [" 80,5 ", 80.5], ["80", 80], ["1499.9", 1499.9], [".5", 0.5]];
  good.forEach(([s, want]) => ok(V.parseWeight(s) === want, `'${s}' -> ${want}`));
  const bad = ["", "abc", "80,5,1", "1.234,5", "1,234.5", "80 kg", "-80", "8 0", null, undefined];
  ok(bad.every((s) => Number.isNaN(V.parseWeight(s))), "'', letters, two marks, both marks, units, signs and spaces -> NaN");
}

console.log("3. auth.js keeps the same bounds inline (pages without weight-validate.js)");
{
  const src = fs.readFileSync(path.join(__dirname, "../assets/js/auth.js"), "utf8");
  const marker = "/* weight bounds: keep equal to weight-validate.js */";
  const at = src.indexOf(marker);
  ok(at >= 0 && src.indexOf(marker, at + 1) < 0, "auth.js has the bounds marker exactly once");
  const block = src.slice(at, at + 400);
  const lb = /unit === "lb"\) return r >= ([\d.]+) && r <= ([\d.]+);/.exec(block), kg = /unit === "kg"\) return r >= ([\d.]+) && r <= ([\d.]+);/.exec(block);
  ok(!!lb && !!kg, "the lb and kg bounds follow the marker");
  const inline = lb && kg ? { lb: { min: +lb[1], max: +lb[2] }, kg: { min: +kg[1], max: +kg[2] } } : null;
  ok(JSON.stringify(inline) === JSON.stringify(V.BOUNDS), `auth.js bounds ${JSON.stringify(inline)} equal BMWeightValidate.BOUNDS ${JSON.stringify(V.BOUNDS)}`);
  ok(/Math\.round\(w \* 10\) \/ 10/.test(src.slice(at - 300, at)), "auth.js rounds to one decimal before checking, like validWeight");
}

console.log("4. plausible(): a weigh-in worth a second look (trend or last weigh-in as the reference)");
{
  const LB = 0.45359237, kg = (lb) => lb * LB;
  ok(V.KG_PER_LB === require("../assets/js/trend.js").KG_PER_LB, "KG_PER_LB equals trend.js's");
  const j = V.plausible(kg(220), kg(200), null, "lb");
  ok(j && j.kind === "jump" && Math.abs(j.diffKg - kg(20)) < 1e-9, "220 lb against a 200 lb trend: jump of +20 lb (" + JSON.stringify(j) + ")");
  const down = V.plausible(kg(180), kg(200), null, "lb");
  ok(down && down.kind === "jump" && down.diffKg < 0, "180 lb against 200 lb: a jump down too");
  ok(V.plausible(kg(201), kg(200), null, "lb") === null, "201 lb against 200 lb: null");
  const u = V.plausible(kg(90.7), 90.7, null, "lb");
  ok(u && u.kind === "unit" && u.suggestUnit === "kg" && u.value === 90.7, "90.7 typed in lb against a 90.7 kg trend: unit, suggest kg, value 90.7 (" + JSON.stringify(u) + ")");
  const u2 = V.plausible(200, kg(200), null, "kg");
  ok(u2 && u2.kind === "unit" && u2.suggestUnit === "lb" && u2.value === 200, "200 typed in kg against a 200 lb trend: unit, suggest lb (" + JSON.stringify(u2) + ")");
  // the limit is max(2.5 kg, 4 x swing)
  ok(V.plausible(80 + 2.4, 80, null, "kg") === null && V.plausible(80 + 2.6, 80, null, "kg").kind === "jump", "no swing yet: 2.4 kg is fine, 2.6 kg is a jump (2.5 kg floor)");
  ok(V.plausible(80 + 3.9, 80, 1, "kg") === null && V.plausible(80 + 4.1, 80, 1, "kg").kind === "jump", "a 1 kg swing: the limit is 4 kg");
  ok(V.plausible(80 + 2.6, 80, 0.3, "kg").kind === "jump", "a small swing (0.3 kg) never lowers the limit below 2.5 kg");
  // the unit check needs the other reading within 3% AND the typed one more than 15% off
  ok(V.plausible(kg(93), 90.7, null, "lb").kind === "unit", "93 lb against 90.7 kg: within 3% read as kg, so unit");
  ok(V.plausible(kg(95), 90.7, null, "lb").kind !== "unit", "95 lb against 90.7 kg: 4.7% off read as kg, so not unit (a jump)");
  ok(V.plausible(kg(200), kg(200), null, "lb") === null, "the same as the trend: null");
  ok([[NaN, 80], [80, NaN], [80, null], [0, 80], [80, 0], [-5, 80]].every(([a, b]) => V.plausible(a, b, null, "kg") === null), "no usable weight or reference: null");
  ok(V.plausible(kg(90.7), 90.7, null).kind === "jump", "unit not given: no unit check, only the jump check");
}

console.log("5. Dates: the person's own today, real calendar dates, 2000-01-01 to today");
{
  ok(V.MIN_DATE === "2000-01-01", "MIN_DATE is 2000-01-01 (weight_log_logged_on_check)");
  ok(V.localToday(new Date(2026, 11, 18, 23, 59)) === "2026-12-18" && V.localToday(new Date(2026, 0, 1, 0, 0)) === "2026-01-01", "localToday uses the local calendar day, not UTC");
  const d = new Date(); const want = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  ok(V.localToday() === want, "localToday() with no argument is today here (" + want + ", TZ=" + (process.env.TZ || "system") + ")");
  ok(["2026-02-28", "2024-02-29", "2000-01-01"].every(V.validDate), "real dates are valid");
  ok(["2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "26-01-01", "2026-1-1", "", null, 20260101].every((s) => !V.validDate(s)), "impossible or badly written dates are not");
  const T = "2026-12-18";
  ok(V.okDate("2026-12-18", T) && V.okDate("2000-01-01", T) && V.okDate("2026-12-17", T), "today, 2000-01-01 and yesterday are ok");
  ok(!V.okDate("2026-12-19", T) && !V.okDate("1999-12-31", T) && !V.okDate("2026-04-31", T), "tomorrow, before 2000 and impossible dates are not");
  ok(V.okDate(want) && !V.okDate("2999-01-01"), "okDate without today uses localToday()");
  const r = { date: "2026-12-01", weight: 180, unit: "lb" };
  ok(V.rowOk(r, T) && V.rowOk({ date: T, weight: 80.5, unit: "kg" }, T), "rowOk: a good row in lb and in kg");
  ok(![null, {}, { ...r, unit: "st" }, { ...r, weight: 1500 }, { ...r, weight: "180" }, { ...r, date: "2026-12-19" }, { ...r, date: "1999-12-31" }, { ...r, date: "2026-02-30" }].some((x) => V.rowOk(x, T)),
    "rowOk: no row with a bad unit, weight, future, pre-2000 or impossible date");
  const trend = require("../assets/js/trend.js");
  ok(["2026-02-28", "2024-02-29", "2026-02-29", "2026-04-31", "x"].every((s) => V.validDate(s) === trend.validDate(s)), "validDate agrees with trend.js's validDate");
}

console.log("6. auth.js's localRowOk: the same rule, inline where weight-validate.js isn't loaded");
{
  const src = fs.readFileSync(path.join(__dirname, "../assets/js/auth.js"), "utf8");
  const marker = "/* first date: keep equal to weight-validate.js */";
  const at = src.indexOf(marker);
  ok(at >= 0 && src.indexOf(marker, at + 1) < 0, "auth.js has the first-date marker exactly once");
  const m = /^ "(\d{4}-\d{2}-\d{2})"/.exec(src.slice(at + marker.length));
  ok(!!m && m[1] === V.MIN_DATE, "auth.js's inline first date (" + (m && m[1]) + ") equals BMWeightValidate.MIN_DATE");
  const fn = /function localRowOk\(r\) \{\n\s*if \(window\.BMWeightValidate && window\.BMWeightValidate\.rowOk\) return window\.BMWeightValidate\.rowOk\(r, localToday\(\)\);/.test(src);
  ok(fn, "auth.js's localRowOk hands over to BMWeightValidate.rowOk when the page loads it");
  // run auth.js's inline rule (without weight-validate.js) and the shared one on the same rows
  const start = src.indexOf("  function validDay(s) {"), end = src.indexOf("  function localWeighins()");
  const body = src.slice(start, end);
  const make = (withV) => new Function("window", body + "; return localRowOk;")(withV ? { BMWeightValidate: V } : {});
  const inline = make(false), shared = make(true), t = V.localToday();
  const rows = [{ date: t, weight: 180, unit: "lb" }, { date: "2000-01-01", weight: 44, unit: "lb" }, { date: "1999-12-31", weight: 180, unit: "lb" },
    { date: "2026-02-30", weight: 80, unit: "kg" }, { date: "2999-01-01", weight: 80, unit: "kg" }, { date: t, weight: 700.04, unit: "kg" },
    { date: t, weight: 700.1, unit: "kg" }, { date: t, weight: 1499.96, unit: "lb" }, { date: t, weight: "80", unit: "kg" }, { date: t, weight: 80, unit: "st" }, null];
  const a = rows.map(inline), b = rows.map(shared), c = rows.map((r) => V.rowOk(r));
  ok(JSON.stringify(a) === JSON.stringify(c) && JSON.stringify(b) === JSON.stringify(c), "inline, handed-over and BMWeightValidate.rowOk agree on " + rows.length + " rows (" + c.map(Number).join("") + ")");
}

console.log("7. Every weight and goal input takes a decimal comma: text inputs read with parseWeight (W2)");
{
  const read = (f) => fs.readFileSync(path.join(__dirname, "../assets/js/" + f), "utf8");
  const src = { "members.js": read("members.js"), "weight-tracker.js": read("weight-tracker.js") };
  Object.keys(src).forEach((f) => ok(!/type="number"/.test(src[f]), f + ": no type=\"number\" input left"));
  // the weight inputs: the sheet's w, the log form's #wt-weight, past rows, the goal form's target, step and range
  const WANT = { "members.js": ['name="w"'], "weight-tracker.js": ['id="wt-weight"', 'data-draft="past-w', 'id="wt-lo"', 'id="wt-hi"', 'id="wt-target"', 'id="wt-step"'] };
  Object.keys(WANT).forEach((f) => WANT[f].forEach((key) => {
    const tags = (src[f].match(/<input\b[^>]*/g) || []).filter((t) => t.includes(key));
    const t = tags[0] || "";
    ok(tags.length === 1 && /type="text"/.test(t) && /inputmode="decimal"/.test(t) && /class="bm-num"/.test(t) && /autocomplete="off"/.test(t) && /spellcheck="false"/.test(t) && !/\s(min|max|step)="/.test(t),
      f + " " + key + ": type=text, inputmode=decimal, class bm-num, autocomplete off, spellcheck false, no min/max/step");
  }));
  // no parseFloat reads a typed value: the only parseFloat left is the chart's stroke width in members.js
  const pf = Object.keys(src).map((f) => (src[f].match(/parseFloat\([^)]*\)/g) || []).map((x) => f + ": " + x)).flat();
  ok(pf.length === 1 && pf[0] === "members.js: parseFloat(cs.strokeWidth)", "no parseFloat reads a weight input (" + JSON.stringify(pf) + ")");
  // the range words on screen are the bounds validWeight checks
  const win = {}; new Function("window", read("weight-copy.js"))(win);
  const C = win.BM_WEIGHT_COPY;
  ok(C.weightRange("lb") === "Enter a weight between 44 and 1,499 lb." && C.weightRange("kg") === "Enter a weight between 20 and 700 kg.", "range words per unit");
  ok(V.BOUNDS.lb.min === 44 && Math.floor(V.BOUNDS.lb.max) === 1499 && V.BOUNDS.kg.min === 20 && V.BOUNDS.kg.max === 700 && V.validWeight(44, "lb") && !V.validWeight(43.9, "lb") && V.validWeight(1499.9, "lb") && !V.validWeight(1499.96, "lb") && V.validWeight(20, "kg") && V.validWeight(700, "kg") && !V.validWeight(700.1, "kg"),
    "the range words match validWeight's bounds (44-1,499.9 lb, 20-700 kg)");
  // PENDING (A7 batch 3): the plausibility prompt's words and screens wait for Tony; plausible() above stays
  ok(["plausJump", "plausUnit", "useUnit", "saveAnyway", "importCheck", "editNewDate", "loadFailed", "tryAgain"].every((k) => !(k in C)),
    "PENDING A7-b3: no plausibility, edit-date hint or load-failure words in weight-copy.js (on claude/youthful-hopper-2u9hml-area-weight-pending-A7-b3) (stale-entry check)");
  ok(!/\.plausible\(|plausJump|saveAnyway|editNewDate|loadFailed/.test(src["members.js"] + src["weight-tracker.js"]),
    "PENDING A7-b3: neither the sheet nor the tracker calls plausible() or shows those words (on claude/youthful-hopper-2u9hml-area-weight-pending-A7-b3) (stale-entry check)");
}

console.log("W3. The charts' summaries (plan wording) and no dead prediction tabs");
{
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", "assets", f), "utf8");
  const win = {}; new Function("window", read("js/weight-copy.js"))(win);
  const C = win.BM_WEIGHT_COPY;
  ok(C.chartSummary(30, "207.1", "205.0", "lb", "down 2.1 lb", "205.6 lb", "Dec 18") === "Weight trend, last 30 days: 207.1 to 205.0 lb, down 2.1 lb. Latest weigh-in 205.6 lb on Dec 18.", "chartSummary: the plan's example");
  ok(C.predictSummary("−0.6 lb", "204.4 lb", "202.4 lb") === "At −0.6 lb a week: 204.4 lb in 7 days, 202.4 lb in 30 days.", "predictSummary: the plan's example");
  ok(C.seeAllWeighins === "See all weigh-ins", "'See all weigh-ins'");
  ok(!("exampleSummary" in C), "PENDING A7-b3: no 'Example chart, not your data.' summary prefix (on claude/youthful-hopper-2u9hml-area-weight-pending-A7-b3) (stale-entry check)");
  // the predictions box once had Current / Overall tabs; no markup renders them, so neither the CSS nor a handler stays
  const css = fs.readdirSync(path.join(__dirname, "..", "assets", "css")).map((f) => read("css/" + f)).join("\n");
  ok(!/wt-predtabs/.test(css) && !/wt-predtabs|dataset\.pred\b/.test(read("js/weight-tracker.js")), "no .wt-predtabs rule in assets/css and no data-pred handler in weight-tracker.js");
}

console.log("W6. Without an account: the copy (plan wording), local saves that keep another tab's, one storage listener");
{
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", "assets", f), "utf8");
  const win = {}; new Function("window", read("js/weight-copy.js"))(win);
  const C = win.BM_WEIGHT_COPY;
  const wt = read("js/weight-tracker.js"), ws = read("js/weight-store.js");
  // PENDING (A7 batch 3): the new CTA note, the try-it link and the storage warning wait for Tony
  ok(["landCtaNoteFree", "tryLocal", "storageRisk", "storageRiskSignIn", "storageRiskOr", "storageRiskExport", "storageRiskEnd"].every((k) => !(k in C)) && !/try-local|bm\.wtLocal/.test(wt),
    "PENDING A7-b3: no new CTA note, try-it link or storage warning (on claude/youthful-hopper-2u9hml-area-weight-pending-A7-b3) (stale-entry check)");
  ok(C.savedLocalSignIn === "Saved on this device only." && C.signInToKeep === "Sign in to keep it.",
    "the earlier words stay: 'Saved on this device only. Sign in to keep it.'");
  // the note under 'Start tracking free' names no sign-in method (P1: Google and an email code are both offered;
  // tests/signin.browser.js checks it on the page), so it is no longer 'Free account required · Sign in with Google'
  ok(/wt-ctanote">' \+ how \+/.test(wt) && /var how = "Free · Sign in to keep it on every device";/.test(wt) && !/Free account required/.test(wt),
    "the CTA note names no sign-in method: 'Free · Sign in to keep it on every device', not 'Free account required · …'");
  const listeners = (src) => (src.match(/addEventListener\(\s*["']storage["']/g) || []).length;
  ok(listeners(ws) === 1 && listeners(wt) === 0 && /S\.onChange\s*=/.test(wt), "one storage listener, in weight-store.js; weight-tracker.js sets S.onChange (" + listeners(ws) + " + " + listeners(wt) + ")");

  // weight-store.js in a stub window: another tab writes to localStorage without this tab hearing about it yet
  const vm = require("vm");
  const mem = {}, heard = [];
  const localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const w = { addEventListener: (t, fn) => heard.push([t, fn]) };
  vm.runInContext(read("js/weight-store.js"), vm.createContext({ window: w, localStorage, Promise, Date, Math, JSON, String, Array, Object }));
  const S = w.BMWeightStore, e = (d, wt) => ({ date: d, weight: wt, unit: "lb", note: "", tags: [], edited: "2026-01-01T00:00:00Z" });
  const dates = () => JSON.parse(mem["bm.weighins"] || "[]").map((x) => x.date).join(",");
  mem["bm.weighins"] = JSON.stringify([e("2026-03-01", 200)]);
  (async () => {
    await S.open(null);
    mem["bm.weighins"] = JSON.stringify([e("2026-03-01", 200), e("2026-03-02", 199)]);       // the other tab's save
    await S.upsert(e("2026-03-03", 198));
    ok(dates() === "2026-03-01,2026-03-02,2026-03-03" && S.entries.map((x) => x.date).join(",") === dates(), "upsert re-reads storage first: the other tab's weigh-in stays (" + dates() + ")");
    mem["bm.weighins"] = JSON.stringify(JSON.parse(mem["bm.weighins"]).concat([e("2026-03-04", 197)]));
    await S.remove("2026-03-01");
    ok(dates() === "2026-03-02,2026-03-03,2026-03-04" && S.entries.length === 3, "remove re-reads storage first: the other tab's later weigh-in stays (" + dates() + ")");
    const st = heard.filter((h) => h[0] === "storage");
    let calls = 0; S.onChange = () => { calls++; };
    mem["bm.weighins"] = JSON.stringify([e("2026-03-05", 196)]); mem["bm.weightSettings"] = JSON.stringify({ goal_mode: "lose" });
    st[0][1]({ key: "unrelated" });
    ok(st.length === 1 && calls === 0 && S.entries.length === 3, "the storage listener ignores other keys");
    st[0][1]({ key: "bm.weighins" });
    ok(calls === 1 && S.entries.length === 1 && S.entries[0].date === "2026-03-05" && S.settings.goal_mode === "lose", "bm.weighins changed in another tab: entries and settings read again, S.onChange called once");
    st[0][1]({ key: "bm.weightSettings" }); st[0][1]({ key: null });
    ok(calls === 3, "bm.weightSettings and a cleared storage (key null) also call S.onChange");
    S.mode = "account"; st[0][1]({ key: "bm.weighins" });
    ok(calls === 3, "signed in: another tab's local save is ignored");
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  })().catch((er) => { console.error(er); process.exit(1); });
}

