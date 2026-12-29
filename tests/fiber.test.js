// Tests for assets/js/fiber-math.js, the food list helpers in assets/js/fiber-foods.js and fiber-calculator/foods.csv. Run: node tests/fiber.test.js   (no installs needed)
// Ports every check from the handoff's Fiber-Checks.mjs against the real page module, then adds the
// unit, sorting and search rules the page relies on.
"use strict";
const fs = require("fs");
const path = require("path");
const F = require("../assets/js/fiber-math.js");
const L = require("../assets/js/fiber-foods.js");
const csv = fs.readFileSync(path.join(__dirname, "../fiber-calculator/foods.csv"), "utf8");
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

// ---------- the food list: fiber-calculator/foods.csv, shown as written ----------
const foods = L.readFoods(csv);
const names = list => list.map(f => f.food);
eq(foods.length, 40, "40 foods");
eq(new Set(names(foods)).size, 40, "40 different names");
eq(L.COLUMNS, ["food", "serving_size", "calories", "fiber_g", "fiber_g_per_100_cal"], "the CSV's five columns");
// The page shows the CSV's own values: every field round-trips from the raw file, nothing recalculated.
const raw = csv.trim().split(/\r?\n/).slice(1).map(l => l.split(","));
eq(foods.map(f => [f.food, f.serving_size, f.calories, f.fiber_g, f.fiber_g_per_100_cal]), raw.map(r => r.slice(0, 5)), "every record is the CSV row, unchanged");
// Every row says where it comes from, adds up, and uses the same portion as the foods it sits beside.
ok(raw.every(r => r.length === 7 && (/^USDA \d+$/.test(r[5]) ? Number(r[6]) > 0 : r[5] === "label" && r[6] === "")), "every row has a USDA record and a weight, or a label");
eq(raw.filter(r => r[5] === "label").map(r => r[0]).sort(), ["Cauliflower rice", "Mission Carb Balance", "OLIPOP Vintage Cola", "Thomas' Light English muffin"], "the four label rows, which the Sources say");
ok(raw.every(r => Math.abs(100 * r[3] / r[2] - r[4]) <= 0.25 + 25 / r[2] + 0.05 * r[4]), "fiber per 100 calories fits the serving's own numbers");
const portion = n => foods.find(f => f.food === n).serving_size;
ok(["Navy beans", "Green peas", "Split peas", "Lentils", "Black beans", "Pinto beans", "Lima beans", "Chickpeas", "Kidney beans", "Refried beans", "Edamame"].every(n => portion(n).startsWith("1/2 cup")), "beans, peas and lentils: half a cup");
ok(["Artichoke hearts", "Broccoli", "Turnip greens", "Collard greens", "Carrots", "Cauliflower rice"].every(n => portion(n).startsWith("1 cup")), "other vegetables: a cup");
ok(["Chia seeds", "Almonds", "Sunflower seeds", "Pistachios"].every(n => portion(n).startsWith("1 oz")), "nuts and seeds: an ounce");
// Per serving (the default): CSV order holds for ties, ranking runs most first.
const bySrv = L.rank(foods, "serving");
eq(names(bySrv), names(foods), "per serving keeps the CSV order (the file is already in that order)");
eq(bySrv.slice(0, 4).map(f => [f.food, L.show(f.fiber_g)]), [["Mission Carb Balance", "15"], ["Chia seeds", "10"], ["Artichoke hearts", "9.5"], ["Navy beans", "9.5"]], "per serving starts Mission 15, Chia 10, Artichoke 9.5, Navy beans 9.5");
eq([bySrv[39].food, L.show(bySrv[39].fiber_g)], ["Cauliflower rice", "2"], "per serving ends with Cauliflower rice 2");
ok(bySrv.every((f, i) => i === 0 || Number(bySrv[i - 1].fiber_g) >= Number(f.fiber_g)), "per serving descending");
// Per 100 cal
const byCal = L.rank(foods, "cal");
eq(byCal.slice(0, 3).map(f => [f.food, L.show(f.fiber_g_per_100_cal)]), [["Mission Carb Balance", "21.5"], ["OLIPOP Vintage Cola", "18"], ["Turnip greens", "17.5"]], "per 100 cal starts Mission 21.5, OLIPOP 18, Turnip greens 17.5");
eq([byCal[39].food, L.show(byCal[39].fiber_g_per_100_cal)], ["Pistachios", "2"], "per 100 cal ends with Pistachios 2");
ok(byCal.every((f, i) => i === 0 || Number(byCal[i - 1].fiber_g_per_100_cal) >= Number(f.fiber_g_per_100_cal)), "per 100 cal descending");
// Ties keep the CSV order in both modes.
for (const [m, col, list] of [["serving", "fiber_g", bySrv], ["cal", "fiber_g_per_100_cal", byCal]]) {
  ok(list.every((f, i) => i === 0 || Number(list[i - 1][col]) !== Number(f[col]) || list[i - 1].order < f.order), m + ": equal values keep the CSV order");
}
eq(names(L.rank(foods, "serving")), names(bySrv), "switching back restores the first order");
ok(L.rank(foods, "cal") !== foods && names(foods).join() === names(L.readFoods(csv)).join(), "ranking returns a copy and leaves the data alone");
// Display only: values without trailing zeros, fraction glyphs in the serving line.
eq(["15.0", "9.5", "2.0", "21.5", "18"].map(L.show), ["15", "9.5", "2", "21.5", "18"], "values drop trailing zeros only");
eq(["1/2 cup cooked", "1 1/2 cups", "1/4 cup", "28 g"].map(L.servingText), ["\u00BD cup cooked", "1\u00BD cups", "\u00BC cup", "28 g"], "fraction glyphs for display");
// The parser handles quoted fields, commas, doubled quotes and CRLF, so later edits to the file can't break it.
eq(L.parseCSV('a,b\r\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']], "quoted CSV fields");
throws(() => L.readFoods("food,calories\nA,1\n"), "a missing column fails loudly");
throws(() => L.readFoods("food,serving_size,calories,fiber_g,fiber_g_per_100_cal\nA,1 cup,ten,1,1\n"), "a non-number value fails loudly");

// ---------- the line under a food: it must never read as a serving having the per-100-calorie number ----------
const row = (n, m) => L.rowText(foods.find(f => f.food === n), m);
eq(row("Turnip greens", "serving"), "1 cup cooked \u00B7 29\u00A0cal", "per serving: the serving and its calories");
eq(row("Turnip greens", "cal"), "1 cup cooked =\u00A05\u00A0g", "per 100 cal: what one serving has");
ok(foods.every(f => L.rowText(f, "cal").endsWith(" =\u00A0" + L.show(f.fiber_g) + "\u00A0g")), "per 100 cal: every row says what a serving has");
// The page shows no range at the 25 g minimum: whenever it does show one, it is at least 3 g wide.
for (let k = 1; k <= 6000; k++) { const p = F.fiberPlan(k); if (!p.targetFloored && p.high - p.low < 3) { ok(false, "narrow range at " + k); break; } }
ok(true, "no narrow range is ever shown");

console.log("fiber: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
