// Tests for assets/js/fiber-math.js and fiber-calculator/foods.json. Run: node tests/fiber.test.js   (no installs needed)
// Ports every check from the handoff's Fiber-Checks.mjs against the real page module, then adds the
// unit, sorting and search rules the page relies on.
"use strict";
const fs = require("fs");
const path = require("path");
const F = require("../assets/js/fiber-math.js");
const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../fiber-calculator/foods.json"), "utf8"));
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log("  FAIL", msg); } }
function throws(fn, msg) { let t = false; try { fn(); } catch (e) { t = true; } ok(t, msg); }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + "  got " + JSON.stringify(a) + " want " + JSON.stringify(b)); }

// ---------- fiber targets: the 17 boundary examples ----------
const tests = [
  [1200,25,25,25],[1500,25,25,25],[1593,25,25,25],[1594,25,25,26],
  [1750,25,25,28],[1786,25,25,29],[1800,25,25,29],[1821,25,25,29],
  [1822,25,26,29],[2000,25,28,32],[2084,25,29,33],[2125,26,30,34],
  [2250,27,32,36],[2500,30,35,40],[2750,33,39,44],[3000,36,42,48],[3500,42,49,56]
];
for (const [k, l, t, h] of tests) {
  const r = F.fiberPlan(k);
  eq([r.low, r.target, r.high, r.collapsed], [l, t, h, l === h], "plan " + k);
  if (l === h) ok(r.position === null, "collapsed position null " + k);
  else ok(Math.abs(r.position - (t - l) / (h - l)) < 1e-9, "position " + k);
}

// ---------- every whole calorie value from 1 to 99,999 ----------
let prev = [25, 25, 25], bad = 0;
for (let k = 1; k <= 99999; k++) {
  const r = F.fiberPlan(k), v = [r.low, r.target, r.high];
  if (!(r.low >= 25 && r.low <= r.target && r.target <= r.high && r.collapsed === (r.low === r.high))) bad++;
  if (!(r.collapsed ? r.position === null : r.position >= 0 && r.position <= 1)) bad++;
  v.forEach((g, i) => {
    const units = k * F.RATES[i];
    if (!(g >= prev[i] && Number.isInteger(g))) bad++;
    if (g !== Math.max(25, Math.trunc(units / 1000) + Number(units % 1000 >= 500))) bad++;
  });
  if (r.floored !== (Math.floor((k * 12 + 500) / 1000) < 25)) bad++;
  if (r.aboveEvidence !== (r.target > 40)) bad++;
  if (r.targetFloored !== (Math.floor((k * 14 + 500) / 1000) < 25)) bad++;
  if (r.targetFloored && (r.target !== 25 || !r.floored)) bad++;
  prev = v;
}
ok(bad === 0, "1..99,999 calorie sweep (" + bad + " problems)");
for (const k of [0, -100, 2500.4, NaN, null, "", Infinity, 100000, "2500", undefined]) throws(() => F.fiberPlan(k), "rejects kcal " + String(k));
ok(F.isKcal(1) && F.isKcal(99999) && !F.isKcal(0) && !F.isKcal(100000) && !F.isKcal(1.5), "isKcal bounds");

// Flags the results use
ok(F.fiberPlan(1500).floored && F.fiberPlan(2041).floored && !F.fiberPlan(2042).floored, "floor flag flips where 12 g per 1,000 reaches 25");
ok(F.fiberPlan(2042).lowBeforeFloor === 25 && F.fiberPlan(1800).lowBeforeFloor === 22, "low before floor");
ok(!F.fiberPlan(2750).aboveEvidence && F.fiberPlan(3000).aboveEvidence, "above-evidence flag (target > 40)");
ok(F.fiberPlan(1700).targetFloored && F.fiberPlan(1749).targetFloored && !F.fiberPlan(1750).targetFloored, "target-floored flag: 14 g per 1,000 under 25 g up to 1,749");

// ---------- maintenance calories (Mifflin-St Jeor x activity) ----------
const people = [
  [{ sex: "male", age: 30, kg: 180 * 0.45359237, cm: 70 * 2.54 }, [2139, 2451, 2763, 3075]],
  [{ sex: "female", age: 35, kg: 65, cm: 165 }, [1614, 1850, 2085, 2321]]
];
for (const [p, cals] of people) [1.2, 1.375, 1.55, 1.725].forEach((factor, i) => eq(F.maintenance({ ...p, factor }), cals[i], p.sex + " x" + factor));
for (const b of [{ sex: "" }, { age: 18 }, { age: 35.4 }, { age: 121 }, { factor: 1.8 }, { kg: 0 }, { cm: Infinity }, { kg: NaN }, { cm: 70 }, { kg: 19.99 }, { kg: 500.01 }, { cm: 275.1 }])
  throws(() => F.maintenance({ ...people[0][0], factor: 1.55, ...b }), "rejects " + JSON.stringify(b));
ok(F.maintenance({ sex: "female", age: 19, kg: 20, cm: 80, factor: 1.2 }) > 0, "smallest accepted person gets a positive estimate");
eq(F.ACTIVITY, { sedentary: 1.2, light: 1.375, moderate: 1.55, very: 1.725 }, "activity factors");
eq(F.roundHalfUp(2.5), 3, "half rounds up"); eq(F.roundHalfUp(2763.21), 2763, "rounds down below half");

// ---------- units: precise both ways ----------
ok(Math.abs(F.lbToKg(180) - 81.6466266) < 1e-6, "180 lb in kg");
ok(Math.abs(F.kgToLb(F.lbToKg(180)) - 180) < 1e-9, "lb -> kg -> lb exact");
ok(Math.abs(F.ftInToCm(5, 10) - 177.8) < 1e-9, "5 ft 10 in = 177.8 cm");
let x = 177.8; for (let i = 0; i < 50; i++) { const fi = F.cmToFtIn(x); x = F.ftInToCm(fi.ft, fi.inches); }
ok(Math.abs(x - 177.8) < 1e-9, "50 cm <-> ft/in round trips stay exact");
eq(F.cmToFtIn(177.8).ft, 5, "177.8 cm is 5 ft"); ok(Math.abs(F.cmToFtIn(177.8).inches - 10) < 1e-9, "and 10 in");

// ---------- the shipped food data ----------
const pairs = {
  "navy-beans":[127,96],bulgur:[152,82],"split-peas":[114,81],raspberries:[64,80],
  lentils:[115,78],"pinto-beans":[122,77],blackberries:[62,76],"black-beans":[114,75],
  "whole-wheat-spaghetti":[174,64],"pearled-barley":[194,60],"kidney-beans":[112,57],
  pear:[101,55],quinoa:[222,52],broccoli:[55,51],avocado:[120,50],apple:[95,44],
  "chia-seeds":[58,41],oatmeal:[166,40],"sweet-potato":[103,38],"dried-figs":[93,37],
  potato:[163,36],pumpkin:[42,36],almonds:[164,35],popcorn:[93,35],banana:[105,31]
};
eq(data.foods.map(f => f.id).sort(), Object.keys(pairs).sort(), "the 25 food ids");
for (const f of data.foods) {
  const ref = f.reference;
  ok(f.serving && f.name && data.sources[ref.source] && /^https:\/\//.test(data.sources[ref.source].url), f.id + " source link");
  eq([f.kcal, Math.round(f.fiberG * 10)], pairs[f.id], f.id + " serving pair");
  ok(f.kcal === ref.kcal * ref.multiplier && f.fiberG === ref.fiberG * ref.multiplier, f.id + " multiplier applied once");
  const n = 100 * Math.round(f.fiberG * 10);
  eq(f.fiberGPer100Kcal, Math.floor((2 * n + f.kcal) / (2 * f.kcal)) / 10, f.id + " density in JSON");
  eq(F.fmtDensity(f), f.fiberGPer100Kcal.toFixed(1), f.id + " page density matches JSON");
  ok(Math.abs(F.density(f) - 100 * f.fiberG / f.kcal) < 1e-12, f.id + " density is 100 x fiber / kcal");
  ok(f.icon.length === 12 && f.icon.every(l => l.length === 12 && [...l].every(p => p === "." || /^#[0-9a-f]{6}$/i.test(data.iconPalette[p]))), f.id + " 12x12 icon");
}

// ---------- sorting and search ----------
const ids = list => list.map(f => f.id);
const byFiber = F.sortFoods(data.foods, "fiber");
eq(byFiber[0].id, "navy-beans", "fiber sort leads with navy beans");
ok(byFiber.every((f, i) => i === 0 || byFiber[i - 1].fiberG >= f.fiberG), "fiber sort descending");
const byDensity = F.sortFoods(data.foods, "density");
eq(ids(byDensity).slice(0, 3), ["raspberries", "blackberries", "broccoli"], "density sort leads with raspberries 12.5");
eq(F.fmtDensity(byDensity[0]), "12.5", "raspberries show 12.5 g per 100 cal");
const byKcal = F.sortFoods(data.foods, "kcal");
ok(byKcal.every((f, i) => i === 0 || byKcal[i - 1].kcal <= f.kcal), "calorie sort ascending");
const byName = F.sortFoods(data.foods, "name");
ok(byName.every((f, i) => i === 0 || byName[i - 1].name.toLowerCase() <= f.name.toLowerCase()), "name sort A-Z");
// Ties break by name: popcorn (3.5 g) and almonds (3.5 g) share fiber per serving.
const tie = byFiber.filter(f => Math.round(f.fiberG * 10) === 35).map(f => f.name);
eq(tie, tie.slice().sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1), "equal fiber breaks ties by name");
const before = ids(data.foods).join(); F.sortFoods(data.foods, "name");
ok(F.sortFoods(data.foods, "fiber") !== data.foods && ids(data.foods).join() === before, "sort returns a copy and leaves the data order alone");
eq(ids(F.filterFoods(data.foods, "")), ids(data.foods), "blank search keeps all");
ok(F.filterFoods(data.foods, "BERRIES").length >= 2, "search is case-insensitive");
eq(F.filterFoods(data.foods, "zzzz").length, 0, "no-match search is empty");

console.log("fiber: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
