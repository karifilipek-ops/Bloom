// The one weight rule, shared by every place a weight is typed, imported or uploaded. Pure: no page or storage code.
// Browser: window.BMWeightValidate. Node (tests): module.exports.
//   - round1(x)              one decimal, the way weights are stored
//   - parseWeight(str)       "80.5", "80,5", " 80 " -> number; NaN for anything else ("", letters, "1.234,5", "80,5,1")
//   - validWeight(v, unit)   per-unit bounds on the ROUNDED value: lb 44.0-1,499.9, kg 20.0-700.0 (any other unit: false),
//                            so nothing that rounds to 1500.0 or 0.0 ever reaches the database
// auth.js can't rely on this file being loaded, so it repeats BOUNDS inline; tests/weight-validate.test.js keeps the two equal.
(function (root) {
  "use strict";
  var BOUNDS = { lb: { min: 44, max: 1499.9 }, kg: { min: 20, max: 700 } };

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
  var api = { BOUNDS: BOUNDS, round1: round1, parseWeight: parseWeight, validWeight: validWeight };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BMWeightValidate = api;
})(this);
