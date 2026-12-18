// Fiber Calculator math (/fiber-calculator/). No DOM and no network: the page (assets/js/fiber.js) and the
// Node tests (tests/fiber.test.js) both load this one file, so the numbers on the page are the numbers tested.
//
// Daily fiber: 14 g per 1,000 calories (the USDA review's reference), a 12-16 g per 1,000 calories planning
// range around it, and a 25 g a day adult minimum (WHO: at least 25 g a day of naturally occurring fiber
// from foods). Each of the three is worked out on its own, rounded to whole grams with halves going up, then
// raised to 25 g if it falls below. Nothing caps the result.
//
// Maintenance estimate (the "Estimate" mode): Mifflin-St Jeor resting calories times one activity factor.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BloomFiber = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var RATES = [12, 14, 16];             // g per 1,000 calories: low end, target, high end
  var FLOOR_G = 25;                     // adult minimum from foods (WHO)
  var EVIDENCE_G = 40;                  // above this, say that the evidence is thinner (no cap)
  var MAX_KCAL = 99999;
  var LB_TO_KG = 0.45359237;            // exact, by definition
  var IN_TO_CM = 2.54;                  // exact, by definition
  var ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, very: 1.725 };
  var FACTORS = Object.keys(ACTIVITY).map(function (k) { return ACTIVITY[k]; });

  // Grams for one rate before the floor. kcal x rate is an exact integer, so rounding halves up in integer
  // math avoids floating-point drift: 1,594 x 16 = 25,504 -> 25.504 g -> 26 g.
  function rawGrams(kcal, rate) { return Math.floor((kcal * rate + 500) / 1000); }

  function isKcal(kcal) { return Number.isSafeInteger(kcal) && kcal >= 1 && kcal <= MAX_KCAL; }

  // fiberPlan(kcal): kcal is a whole number of calories from 1 to 99,999 (anything else throws a RangeError).
  // Returns { low, target, high, collapsed, position, lowBeforeFloor, floored, targetFloored, aboveEvidence }.
  // position is where the target sits between low (0) and high (1); null when low equals high.
  function fiberPlan(kcal) {
    if (!isKcal(kcal)) throw new RangeError("Enter a whole number of calories from 1 to 99,999.");
    var raw = RATES.map(function (rate) { return rawGrams(kcal, rate); });
    var g = raw.map(function (v) { return Math.max(FLOOR_G, v); });
    var low = g[0], target = g[1], high = g[2], collapsed = low === high;
    return {
      kcal: kcal, low: low, target: target, high: high, collapsed: collapsed,
      position: collapsed ? null : (target - low) / (high - low),
      lowBeforeFloor: raw[0],
      floored: raw[0] < FLOOR_G,          // the 12 g end on its own would be under 25 g
      targetFloored: raw[1] < FLOOR_G,    // 14 g per 1,000 on its own would be under 25 g (target raised to 25 g)
      aboveEvidence: target > EVIDENCE_G
    };
  }

  // maintenance({ sex: "male"|"female", age: whole years 19-120, kg: 20-500, cm: 80-275, factor: one of
  // 1.2, 1.375, 1.55, 1.725 }) -> whole calories a day. Throws a RangeError for anything else.
  function maintenance(p) {
    p = p || {};
    var sex = p.sex, age = p.age, kg = p.kg, cm = p.cm, factor = p.factor;
    if ((sex !== "male" && sex !== "female") || !Number.isInteger(age) || age < 19 || age > 120 ||
        typeof kg !== "number" || !isFinite(kg) || kg < 20 || kg > 500 ||
        typeof cm !== "number" || !isFinite(cm) || cm < 80 || cm > 275 ||
        FACTORS.indexOf(factor) < 0) throw new RangeError("Check your measurements and activity.");
    var resting = restingKcal(sex, age, kg, cm);
    if (!(resting > 0)) throw new RangeError("Check your measurements.");
    return roundHalfUp(resting * factor);
  }

  // Mifflin-St Jeor (1990): 10 x kg + 6.25 x cm - 5 x years, +5 for men, -161 for women.
  function restingKcal(sex, age, kg, cm) { return 10 * kg + 6.25 * cm - 5 * age + (sex === "male" ? 5 : -161); }

  // Nearest whole number, positive halves up. The tiny nudge keeps a true .5 that floating point stores as
  // .4999999999 rounding up as it should; it can't move any other value across a half.
  function roundHalfUp(v) { return Math.floor(v + 0.5 + 1e-9); }

  // Unit conversions, kept at full precision (rounding is for display only).
  function lbToKg(lb) { return lb * LB_TO_KG; }
  function kgToLb(kg) { return kg / LB_TO_KG; }
  function ftInToCm(ft, inches) { return (ft * 12 + inches) * IN_TO_CM; }
  function cmToFtIn(cm) { var t = cm / IN_TO_CM, ft = Math.floor(t / 12); return { ft: ft, inches: t - ft * 12 }; }

  // ---- Foods ----
  // Each food's kcal and fiberG already describe the serving shown (the source values times
  // reference.multiplier, applied once when the data was made). Density = 100 x fiberG / kcal.
  function density(food) { return 100 * food.fiberG / food.kcal; }
  // Fiber per 100 calories to one decimal, halves up, in integer math on tenths of a gram.
  function densityTenths(food) { var t = Math.round(food.fiberG * 10); return Math.floor((200 * t + food.kcal) / (2 * food.kcal)); }
  function fmtDensity(food) { return (densityTenths(food) / 10).toFixed(1); }
  function fmtGrams(g) { return (Math.round(g * 10) / 10).toFixed(1); }

  var SORTS = {
    fiber: function (a, b) { return b.fiberG - a.fiberG; },          // fiber per serving, most first
    density: function (a, b) { return density(b) - density(a); },   // fiber per 100 calories, most first (unrounded)
    kcal: function (a, b) { return a.kcal - b.kcal; },               // calories, fewest first
    name: function () { return 0; }                                  // A-Z (the name tie-break below)
  };
  function byName(a, b) { var x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  function sortFoods(foods, key) {
    var cmp = SORTS[key] || SORTS.fiber;
    return foods.slice().sort(function (a, b) { return cmp(a, b) || byName(a, b); });
  }
  function norm(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim(); }
  // Every word of the query has to appear in the food's name, category, preparation or serving.
  function filterFoods(foods, query) {
    var words = norm(query).split(" ").filter(Boolean);
    if (!words.length) return foods.slice();
    return foods.filter(function (f) {
      var hay = norm([f.name, f.category, f.preparation, f.serving].join(" "));
      return words.every(function (w) { return hay.indexOf(w) > -1; });
    });
  }

  return {
    RATES: RATES, FLOOR_G: FLOOR_G, EVIDENCE_G: EVIDENCE_G, MAX_KCAL: MAX_KCAL, ACTIVITY: ACTIVITY,
    LB_TO_KG: LB_TO_KG, IN_TO_CM: IN_TO_CM,
    fiberPlan: fiberPlan, maintenance: maintenance, restingKcal: restingKcal, roundHalfUp: roundHalfUp,
    isKcal: isKcal, lbToKg: lbToKg, kgToLb: kgToLb, ftInToCm: ftInToCm, cmToFtIn: cmToFtIn,
    density: density, densityTenths: densityTenths, fmtDensity: fmtDensity, fmtGrams: fmtGrams,
    sortFoods: sortFoods, filterFoods: filterFoods
  };
});
