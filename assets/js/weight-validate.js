// The one weight rule, shared by every place a weight is typed, imported or uploaded. Pure: no page or storage code.
// Browser: window.BMWeightValidate. Node (tests): module.exports.
//   - round1(x)              one decimal, the way weights are stored
//   - parseWeight(str)       "80.5", "80,5", " 80 " -> number; NaN for anything else ("", letters, "1.234,5", "80,5,1")
//   - validWeight(v, unit)   per-unit bounds on the ROUNDED value: lb 44.0-1,499.9, kg 20.0-700.0 (any other unit: false),
//                            so nothing that rounds to 1500.0 or 0.0 ever reaches the database
//   - localToday(now)        the person's own calendar day, "YYYY-MM-DD" (now: a Date, default the current time)
//   - validDate(s)           a real calendar date written YYYY-MM-DD ("2026-02-30" is false)
//   - okDate(s, today)       validDate, not before MIN_DATE (the database's own floor) and not after today
//                            (today: "YYYY-MM-DD", default localToday())
//   - rowOk(r, today)        a weigh-in { date, weight, unit } that an account would accept: okDate + validWeight
//   - plausible(kgNew, refKg, swingKg, unit)   is a new weigh-in worth a second look? refKg is the trend on that date
//                            (else the last weigh-in), swingKg the normal swing (null: none yet), unit what it was typed
//                            in. { kind: "unit", suggestUnit, value } when the same number read in the other unit is
//                            within 3% of refKg and the typed reading is more than 15% off; { kind: "jump", diffKg }
//                            when it is more than max(2.5 kg, 4 x swing) from refKg; otherwise null.
// auth.js can't rely on this file being loaded, so it repeats BOUNDS and MIN_DATE inline; tests/weight-validate.test.js
// keeps the copies equal.
(function (root) {
  "use strict";
  var BOUNDS = { lb: { min: 44, max: 1499.9 }, kg: { min: 20, max: 700 } };
  var MIN_DATE = "2000-01-01";
  var KG_PER_LB = 0.45359237;
  var JUMP_MIN_KG = 2.5, JUMP_SWINGS = 4, UNIT_CLOSE = 0.03, UNIT_OFF = 0.15;

  function round1(x) { return Math.round(x * 10) / 10; }
  function parseWeight(str) {
    var s = typeof str === "number" ? String(str) : typeof str === "string" ? str.trim() : "";
    if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;   // digits with at most one decimal mark, "." or ","
    return parseFloat(s.replace(",", "."));
  }
  function validWeight(v, unit) {
    var b = BOUNDS[unit];
    if (!b || typeof v !== "number" || !isFinite(v)) return false;
    var r = round1(v);
    return r >= b.min && r <= b.max;
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function localToday(now) {
    var d = now instanceof Date ? now : new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function validDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === "string" ? s : "");
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3], t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  }
  function okDate(s, today) {
    var t = validDate(today) ? today : localToday();
    return validDate(s) && s >= MIN_DATE && s <= t;
  }
  function rowOk(r, today) {
    return !!r && typeof r === "object" && okDate(r.date, today) && (r.unit === "lb" || r.unit === "kg") && validWeight(r.weight, r.unit);
  }

  function num(x) { return typeof x === "number" && isFinite(x); }
  function plausible(kgNew, refKg, swingKg, unit) {
    if (!num(kgNew) || !num(refKg) || !(kgNew > 0) || !(refKg > 0)) return null;
    var off = Math.abs(kgNew - refKg) / refKg;
    if (unit === "lb" || unit === "kg") {
      var typed = unit === "kg" ? kgNew : kgNew / KG_PER_LB;          // the number as typed
      var other = unit === "kg" ? typed * KG_PER_LB : typed;          // that number read in the other unit, in kg
      if (Math.abs(other - refKg) / refKg <= UNIT_CLOSE && off > UNIT_OFF) {
        return { kind: "unit", suggestUnit: unit === "kg" ? "lb" : "kg", value: round1(typed) };
      }
    }
    var diff = kgNew - refKg, limit = Math.max(JUMP_MIN_KG, JUMP_SWINGS * (num(swingKg) && swingKg > 0 ? swingKg : 0));
    return Math.abs(diff) > limit ? { kind: "jump", diffKg: diff } : null;
  }

  var api = { BOUNDS: BOUNDS, MIN_DATE: MIN_DATE, KG_PER_LB: KG_PER_LB, round1: round1, parseWeight: parseWeight, validWeight: validWeight,
              localToday: localToday, validDate: validDate, okDate: okDate, rowOk: rowOk, plausible: plausible };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BMWeightValidate = api;
})(this);
