// Scoring engine for "Where Do You Rank?" (/where-do-you-rank/). No DOM and no network: the page and the Node
// tests (tests/rank-engine.test.js) both load this one file. The groups it reads are the world's adults, by sex, age
// and body weight, estimated by tools/rank/world-model.mjs.
//
// One reference = one metric + one comparison group. F(x) is the share of the group with a value
// of x or less, stored as a normal score z, so F(x) = ndtr(z(x)).
//   Between the stored knots: cubic Hermite z(x).
//   Past the outermost knots: z(x) = z0 + s * x0 * ((x/x0)^lam - 1) / lam   (lam = 0 gives s * x0 * ln(x/x0)).
//   Rep counts: the share above each whole number, so everyone who can't do one is counted at zero.
//
// Percentile = 100 x the share with a strictly worse result (strictly smaller value for neutral measurements).
// Top share = tied + better.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BodymathRank = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SQRT_2PI = Math.sqrt(2 * Math.PI);
  var LOG_SQRT_2PI = Math.log(2 * Math.PI) / 2;

  // Every refused entry is a RangeError with a code: "number", "time", "range", "whole", "percentile", "unit", "data".
  function fail(code, message) { var e = new RangeError(message); e.code = code; return e; }

  // ---------- units and text ----------
  var TO_BASE = {   // factor from the entered unit to the unit each reference is stored in
    "lb>kg": 0.45359237, "kg>kg": 1, "in>cm": 2.54, "cm>cm": 1, "m>cm": 100, "ft>cm": 30.48, "s>s": 1, "min>s": 60,
    "reps>reps": 1, "bpm>bpm": 1, "ml/kg/min>ml/kg/min": 1, "kg/m2>kg/m2": 1
  };
  function convert(value, from, to) {
    if (TO_BASE.hasOwnProperty(from + ">" + to)) return value * TO_BASE[from + ">" + to];
    if (TO_BASE.hasOwnProperty(to + ">" + from)) return value / TO_BASE[to + ">" + from];
    throw fail("unit", "no conversion " + from + " -> " + to);
  }

  var NUMBER = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;
  function toNumber(v) { return typeof v === "number" ? v : typeof v === "string" && NUMBER.test(v) ? Number(v) : NaN; }

  // "6:05", "1:02:03", "5:59.5" or a number of seconds -> seconds.
  function parseTime(t) {
    if (typeof t === "number") return t;
    var parts = String(t).trim().split(":").map(toNumber), out = 0;
    for (var i = 0; i < parts.length; i++) {
      if (!(parts[i] >= 0) || (i > 0 && parts[i] >= 60)) throw fail("time", "bad time '" + t + "'");
      out = out * 60 + parts[i];
    }
    return out;
  }

  // toFixed and toPrecision send an exact tie up; Python sends it to the even digit. toEven(x, digits, up) returns
  // `up` (what JavaScript rounded to) unless x >= 0 is an exact tie whose lower neighbour is even. digits counts
  // places after the point and can be negative (tens, hundreds). toFixed(100) shows a tie in full.
  function toEven(x, digits, up) {
    var s = x.toFixed(100), point = s.indexOf("."), all = s.slice(0, point) + s.slice(point + 1), cut = point + digits;
    if (cut < 1 || !/^50*$/.test(all.slice(cut)) || +all[cut - 1] % 2) return up;
    return digits > 0 ? s.slice(0, point + 1 + digits) : s.slice(0, cut) + new Array(1 - digits).join("0");
  }
  function fixed(x, digits) { return toEven(x, digits, x.toFixed(digits)); }
  function roundEven(x) { var f = Math.floor(x), d = x - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function formatScore(x, unit) {
    if (unit === "s") {
      if (x < 60) return fixed(x, 2) + " s";
      x = roundEven(x);
      var h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), s = x % 60;
      return h ? h + ":" + pad2(m) + ":" + pad2(s) : m + ":" + pad2(s);
    }
    if (unit === "reps") return roundEven(x) + " reps";
    return fixed(x, 1) + " " + unit;
  }

  // ---------- normal distribution ----------
  function poly(c, x) { var v = 0; for (var i = c.length - 1; i >= 0; i--) v = v * x + c[i]; return v; }

  // erfc from the FreeBSD/Sun fdlibm rational approximations (error under 1 unit in the last place).
  // Copyright (C) 1993 by Sun Microsystems, Inc. Permission to use, copy, modify, and distribute this software
  // is freely granted, provided that this notice is preserved.
  var PP = [1.28379167095512558561e-01, -3.25042107247001499370e-01, -2.84817495755985104766e-02, -5.77027029648944159157e-03, -2.37630166566501626084e-05];
  var QQ = [1, 3.97917223959155352819e-01, 6.50222499887672944485e-02, 5.08130628187576562776e-03, 1.32494738004321644526e-04, -3.96022827877536812320e-06];
  var PA = [-2.36211856075265944077e-03, 4.14856118683748331666e-01, -3.72207876035701323847e-01, 3.18346619901161753674e-01, -1.10894694282396677476e-01, 3.54783043256182359371e-02, -2.16637559486879084300e-03];
  var QA = [1, 1.06420880400844228286e-01, 5.40397917702171048937e-01, 7.18286544141962662868e-02, 1.26171219808761642112e-01, 1.36370839120290507362e-02, 1.19844998467991074170e-02];
  var RA = [-9.86494403484714822705e-03, -6.93858572707181764372e-01, -1.05586262253232909814e+01, -6.23753324503260060396e+01, -1.62396669462573470355e+02, -1.84605092906711035994e+02, -8.12874355063065934246e+01, -9.81432934416914548592e+00];
  var SA = [1, 1.96512716674392571292e+01, 1.37657754143519042600e+02, 4.34565877475229228821e+02, 6.45387271733267880336e+02, 4.29008140027567833386e+02, 1.08635005541779435134e+02, 6.57024977031928170135e+00, -6.04244152148580987438e-02];
  var RB = [-9.86494292470009928597e-03, -7.99283237680523006574e-01, -1.77579549177547519889e+01, -1.60636384855821916062e+02, -6.37566443368389627722e+02, -1.02509513161107724954e+03, -4.83519191608651397019e+02];
  var SB = [1, 3.03380607434824582924e+01, 3.25792512996573918826e+02, 1.53672958608443695994e+03, 3.19985821950859553908e+03, 2.55305040643316442583e+03, 4.74528541206955367215e+02, -2.24409524465858183362e+01];
  var ERX = 8.45062911510467529297e-01;
  function erfc(x) {
    var a = Math.abs(x), r;
    if (x !== x) return NaN;
    if (a < 0.84375) { r = x * poly(PP, x * x) / poly(QQ, x * x); return x < 0.25 ? 1 - (x + r) : 0.5 - (r + (x - 0.5)); }
    if (a < 1.25) { r = poly(PA, a - 1) / poly(QA, a - 1); return x < 0 ? 1 + (ERX + r) : 1 - ERX - r; }
    if (a >= 28) return x < 0 ? 2 : 0;
    if (x < -6) return 2;
    var s = 1 / (a * a), z = Math.fround(a);      // z * z is exact, so exp() loses nothing far out in the tail
    r = a < 1 / 0.35 ? poly(RA, s) / poly(SA, s) : poly(RB, s) / poly(SB, s);
    r = Math.exp(-z * z - 0.5625) * Math.exp((z - a) * (z + a) + r) / a;
    return x < 0 ? 2 - r : r;
  }
  function ndtr(z) { return erfc(-z * Math.SQRT1_2) / 2; }
  function logNdtr(z) {
    if (z > 0) return Math.log1p(-ndtr(-z));
    if (z > -35) return Math.log(ndtr(z));
    if (z === -Infinity) return z;
    var u = 1 / (z * z);
    return -z * z / 2 - Math.log(-z) - LOG_SQRT_2PI + Math.log1p(-u * (1 - u * (3 - u * (15 - 105 * u))));
  }
  // The z whose log share below is y. Newton's method from a starting point that is always below the answer;
  // log ndtr is concave, so every step moves up toward it and none overshoots.
  function ndtriExp(y) {
    if (!(y <= 0)) return NaN;
    if (y === 0) return Infinity;
    if (y === -Infinity) return y;
    if (y > -Math.LN2) return -ndtriExp(Math.log(-Math.expm1(y)));
    var z = -Math.sqrt(-2 * y);
    for (var i = 0; i < 60; i++) {
      var l = logNdtr(z), step = (y - l) * Math.exp(l + z * z / 2 + LOG_SQRT_2PI);
      z += step;
      if (Math.abs(step) <= 1e-15 * Math.max(1, -z)) break;
    }
    return z;
  }

  // ---------- rep counts: pmf(k) = share at k, cdf(k) = share at k or fewer, sf(k) = share above k ----------
  // m.more[k] = share above k, for k = 0, 1, 2... Past the end of the list each rep keeps `m.keep` of the share before it.
  function countDistribution(m) {
    var more = m.more, last = more.length - 1;
    function sf(k) { return k < 0 ? 1 : k <= last ? more[k] : more[last] * Math.pow(m.keep, k - last); }
    return { sf: sf, cdf: function (k) { return 1 - sf(k); }, pmf: function (k) { return k < 0 ? 0 : sf(k - 1) - sf(k); } };
  }

  // ---------- tails ----------
  function tailRise(x, x0, t) {
    var r = x / x0;
    return t.s * x0 * (Math.abs(t.lam) < 1e-9 ? Math.log(r) : (Math.pow(r, t.lam) - 1) / t.lam);
  }
  function tailInverse(dz, x0, t) {
    var a = dz / (t.s * x0), b = 1 + t.lam * a;
    if (Math.abs(t.lam) < 1e-9) return x0 * Math.exp(a);
    return b > 0 ? x0 * Math.pow(b, 1 / t.lam) : t.lam > 0 ? 0 : Infinity;
  }

  // ---------- references ----------
  // d: one entry of "references" in /where-do-you-rank/data/<metric>.json.
  function Reference(d) {
    this.d = d; this.id = d.ref_id; this.metric = d.metric;
    this.kind = d.kind; this.unit = d.unit; this.direction = d.direction; this.resolution = d.resolution || 0;
    if (d.kind === "continuous") { this.x = d.knots.x; this.z = d.knots.z; this.m = d.knots.dzdx; }
    else this.dist = countDistribution(d.model);
  }
  var R = Reference.prototype;

  R._segment = function (x) {   // index of the knot at or below x
    var lo = 0, hi = this.x.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (this.x[mid] <= x) lo = mid; else hi = mid; }
    return lo;
  };

  // Normal score of x (continuous references).
  R.zscore = function (x) {
    var X = this.x, Z = this.z, M = this.m, n = X.length - 1;
    if (x <= 0) return -Infinity;
    if (x < X[0]) return Z[0] + tailRise(x, X[0], this.d.lower_tail);
    if (x > X[n]) return Z[n] + tailRise(x, X[n], this.d.upper_tail);
    var i = this._segment(x), h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Z[i] + (t3 - 2 * t2 + t) * h * M[i] + (-2 * t3 + 3 * t2) * Z[i + 1] + (t3 - t2) * h * M[i + 1];
  };
  R.slope = function (x) {   // dz/dx
    var X = this.x, Z = this.z, M = this.m, n = X.length - 1;
    if (x <= 0) return 0;
    if (x < X[0]) return this.d.lower_tail.s * Math.pow(x / X[0], this.d.lower_tail.lam - 1);
    if (x > X[n]) return this.d.upper_tail.s * Math.pow(x / X[n], this.d.upper_tail.lam - 1);
    var i = this._segment(x), h = X[i + 1] - X[i], t = (x - X[i]) / h;
    return 6 * t * (1 - t) * (Z[i + 1] - Z[i]) / h + (3 * t * t - 4 * t + 1) * M[i] + (3 * t * t - 2 * t) * M[i + 1];
  };

  // { smaller, equal, larger } shares by size, whatever counts as better.
  R.shares = function (x) {
    if (this.kind === "count") {
      var k = roundEven(x);
      if (k < 0) return { smaller: 0, equal: 0, larger: 1 };
      return { smaller: k ? this.dist.cdf(k - 1) : 0, equal: this.dist.pmf(k), larger: this.dist.sf(k) };
    }
    if (this.resolution) {   // a continuous quantity reported in whole steps
      var a = this.zscore(x - this.resolution / 2), b = this.zscore(x + this.resolution / 2);
      return { smaller: ndtr(a), equal: Math.max(between(a, b), 0), larger: ndtr(-b) };
    }
    var z = this.zscore(x);
    return { smaller: ndtr(z), equal: 0, larger: ndtr(-z) };
  };
  function between(a, b) { return b < 0 ? ndtr(b) - ndtr(a) : ndtr(-a) - ndtr(-b); }

  // scoreToRank(score, unit): score is a number, or text such as "6:05" for timed events. unit defaults to the
  // stored unit. Throws a RangeError (with a code) for an entry that can't be ranked.
  R.scoreToRank = function (score, unit) {
    var x = this.unit === "s" && typeof score === "string" ? parseTime(score) : toNumber(score);
    if (unit && unit !== this.unit) x = convert(x, unit, this.unit);
    if (!isFinite(x) || x < 0 || (x === 0 && this.kind === "continuous")) throw fail("number", "score must be a positive number (zero is allowed for counts)");
    var g = this.d.valid_range;
    if (g && !(g[0] <= x && x <= g[1])) {
      throw fail("range", "check the entry: " + formatScore(x, this.unit) + " is outside " + formatScore(g[0], this.unit) + " to " + formatScore(g[1], this.unit));
    }
    if (this.kind === "count" && Math.abs(x - roundEven(x)) > 1e-9) throw fail("whole", "reps must be a whole number");
    var s = this.shares(x), lower = this.direction === "lower_better", worse = lower ? s.larger : s.smaller, better = lower ? s.smaller : s.larger;
    return { score: x, unit: this.unit, worseShare: worse, tiedShare: s.equal, betterShare: better, topShare: s.equal + better, percentile: 100 * worse };
  };

  // Score at which `percentile` % of the group is strictly worse. Counts give the nearest count that exists.
  R.rankToScore = function (percentile) {
    if (!(percentile > 0 && percentile < 100)) throw fail("percentile", "percentile must be between 0 and 100, exclusive");
    var q = percentile / 100, lower = this.direction === "lower_better", self = this, best, gap = Infinity, i, off, at;
    if (this.kind === "count") {
      for (i = 0; i <= 2000; i++) { off = Math.abs((i ? this.dist.cdf(i - 1) : 0) - q); if (off < gap) { gap = off; best = i; } }
      return best;
    }
    var z = q > 0.5 ? -ndtriExp(Math.log1p(-q)) : ndtriExp(Math.log(q));
    var x = this.invZ(lower ? -z : z);
    if (!this.resolution) return x;
    for (i = -2; i <= 2; i++) {
      at = roundEven(x / this.resolution) * this.resolution + this.resolution * i;
      off = Math.abs(self.shares(at)[lower ? "larger" : "smaller"] - q);
      if (off < gap) { gap = off; best = at; }
    }
    return best;
  };

  R.invZ = function (z) {
    var n = this.x.length - 1, a = this.x[0], b = this.x[n];
    if (z < this.z[0]) return tailInverse(z - this.z[0], a, this.d.lower_tail);
    if (z > this.z[n]) return tailInverse(z - this.z[n], b, this.d.upper_tail);
    for (var i = 0; i < 200 && b - a >= 1e-12 * Math.max(1, Math.abs(b)); i++) {
      var c = (a + b) / 2;
      if (this.zscore(c) < z) a = c; else b = c;
    }
    return (a + b) / 2;
  };

  // ---------- drawing ----------
  // Exact share per unit at x: the slope of F for continuous references, the share at that count for reps.
  R.density = function (x) {
    if (this.kind === "count") return x === Math.round(x) ? this.dist.pmf(x) : 0;
    if (x <= 0) return 0;
    var z = this.zscore(x);
    return Math.exp(-z * z / 2) / SQRT_2PI * this.slope(x);
  };

  // The group's spread: standard deviation for reps, interquartile range / 1.349 otherwise (equal for a normal curve).
  R.spread = function () {
    if (this._spread) return this._spread;
    if (this.kind === "count") {
      var n = 0, s1 = 0, s2 = 0;
      for (var k = 0; k <= 2000 && this.dist.sf(k - 1) > 1e-12; k++) { var p = this.dist.pmf(k); n += p; s1 += k * p; s2 += k * k * p; }
      this._spread = Math.sqrt(s2 / n - s1 * s1 / (n * n));
    } else this._spread = (this.invZ(0.6744897501960817) - this.invZ(-0.6744897501960817)) / 1.3489795003921634;
    return this._spread;
  };

  // bell() -> the smooth hill the page draws for this group: { height(x), share(x), mode, edge(h) }, in stored units.
  // The raw shape is lumpy (walkers make a second bump on a run, lifters a long shoulder), so the drawing is the closest
  // Box-Cox normal curve instead: z = a + b * t(x), with t a power of x. Growth charts use the same family.
  // It always has one peak and two tails that run out smoothly. The fit is least squares on the share below x.
  // Where many people score zero or close to it, that curve would start at a wall. There it is drawn with a foot a quarter
  // as long as its tail, reaching below zero, and with its peak at zero when that is the usual score.
  // Where more than half score zero, no such hill can be narrow enough: see spike().
  // For drawing only: every rank comes from scoreToRank.
  var FOOT = 4, SHIFTS = [0.8, 1, 1.25, 1.5, 2, 3];      // shifts are in spreads
  R.bell = function () {
    if (this._bell) return this._bell;
    if (this.kind === "count" && this.dist.cdf(0) > 0.5) return (this._bell = this.spike());
    var at = [], i, k, F, best = null, count = this.kind === "count", zeros = count && this.dist.cdf(0) > 0.35;
    if (count) { for (k = 0; k < 2000 && (F = this.dist.cdf(k)) < 0.997; k++) if (F > 0.003) at.push({ x: k + 0.5, F: F }); }
    else for (i = 1; i < 50; i++) at.push({ x: this.invZ(ndtriExp(Math.log(i / 50))), F: i / 50 });
    at.forEach(function (p) { p.z = ndtriExp(Math.log(p.F)); p.w = Math.exp(-p.z * p.z); });
    // peak at `mode`, down to 2% of it at `hi`: a shifted log-normal, whose sides are in the ratio exp(2.797 * sigma)
    function footed(mode, hi) {
      var sigma = Math.log(FOOT) / 2.797, k = (hi - mode) / (FOOT - 1);
      best = { a: 0, b: 1 / sigma, lam: 0, c: k - mode, m: k * Math.exp(sigma * sigma) };
    }
    // the same shape, placed as close to the real shares as it goes
    function fitted() {
      var sigma = Math.log(FOOT) / 2.797, top = at[at.length - 1].x; best = null;
      for (var n = 1; n <= 200; n++) {
        var c = top * n / 100, sw = 0, su = 0, miss = 0, m;
        at.forEach(function (p) { sw += p.w; su += p.w * (Math.log(p.x + c) - sigma * p.z); });
        m = Math.exp(su / sw);
        at.forEach(function (p) { var d = ndtr(Math.log((p.x + c) / m) / sigma) - p.F; miss += d * d; });
        if (!best || miss < best.miss) best = { miss: miss, a: 0, b: 1 / sigma, lam: 0, c: c, m: m };
      }
    }
    if (zeros) { for (k = 8; this.dist.sf(k) > 0.005; k++); footed(0, k); }
    else {
      if (at.length < 3) throw fail("data", "too few steps to draw " + this.id);
      var middle = at[at.length >> 1].x, spread = this.spread();
      (count ? SHIFTS.map(function (f) { return f * spread; }) : [0]).forEach(function (c) {
        for (var n = -40; n <= 50; n++) {
          var lam = n / 10, m = middle + c, sw = 0, st = 0, sz = 0, stt = 0, stz = 0;
          at.forEach(function (p) {
            var u = (p.x + c) / m, t = p.t = lam ? (Math.pow(u, lam) - 1) / lam : Math.log(u);
            sw += p.w; st += p.w * t; sz += p.w * p.z; stt += p.w * t * t; stz += p.w * t * p.z;
          });
          var b = (sw * stz - st * sz) / (sw * stt - st * st), a = (sz - b * st) / sw;
          if (!(b > 0) || (lam > 0 && a - b / lam > -5) || (lam < 0 && a - b / lam < 5)) continue;      // its scale would run out before the tail does
          var miss = 0;
          at.forEach(function (p) { var d = ndtr(a + b * p.t) - p.F; miss += d * d; });
          if (!best || miss < best.miss) best = { miss: miss, a: a, b: b, lam: lam, c: c, m: m };
        }
      });
    }
    this._bell = hill();
    var peak = this._bell.mode, right = this._bell.edge(0.02, 1);
    if (!zeros && right - peak > 6 * (peak - this._bell.edge(0.02, -1))) { fitted(); this._bell = hill(); }
    return this._bell;

    function hill() {
      function score(x) { var u = (x + best.c) / best.m; return u <= 0 ? -Infinity : best.a + best.b * (best.lam ? (Math.pow(u, best.lam) - 1) / best.lam : Math.log(u)); }
      function back(z) { var y = (z - best.a) / best.b, g = 1 + best.lam * y; return (best.lam ? (g > 0 ? Math.pow(g, 1 / best.lam) : best.lam > 0 ? 0 : Infinity) : Math.exp(y)) * best.m - best.c; }
      function slope(x) { var z = score(x); return isFinite(z) ? Math.exp(-z * z / 2) / SQRT_2PI * best.b * Math.pow((x + best.c) / best.m, best.lam - 1) / best.m : 0; }
      var lo = back(-4.5), hi = back(4.5), l = lo, h = hi;
      for (i = 0; i < 100; i++) { var p = l + (h - l) / 3, q = h - (h - l) / 3; if (slope(p) < slope(q)) l = p; else h = q; }
      var mode = (l + h) / 2, top = slope(mode);
      function height(x) { return slope(x) / top; }
      function edge(tall, side) {      // where the hill has come down to `tall` of its peak, on the low (-1) or high (1) side
        var near = mode, far = side < 0 ? lo : hi;
        for (var n = 0; n < 60; n++) { var c = (near + far) / 2; if (height(c) > tall) near = c; else far = c; }
        return far;
      }
      return { height: height, density: slope, share: function (x) { return ndtr(score(x)); }, mode: mode, edge: edge };
    }
  };

  // The hill where more than half score zero (pull-ups, women's push-ups): tall and narrow over zero, then a long low tail,
  // so somebody who does one stands out on the tail and not near the top. Half a bell below zero, a Lorentz curve above it.
  // Its width is the one that comes closest to the real shares, inside what still reads as a hill on a phone.
  R.spike = function () {
    var end = 8, foot, wide, best = Infinity, dist = this.dist, SIDE = Math.sqrt(Math.PI / 2);
    while (dist.sf(end) > 0.005) end++;      // where all but 1 in 200 have stopped: the drawing runs to here
    foot = 0.048 * end;
    function share(x, w) {
      var low = foot * SIDE, all = low + w * Math.PI / 2;
      return (x < 0 ? 2 * low * ndtr(x / foot) : low + w * Math.atan(x / w)) / all;
    }
    for (var i = 32; i <= 60; i++) {
      var w = end * i / 1000, miss = 0;
      for (var k = 0; k <= end; k++) miss = Math.max(miss, Math.abs(share(k + 0.5, w) - dist.cdf(k)));
      if (miss < best) { best = miss; wide = w; }
    }
    function height(x) { return x < 0 ? Math.exp(-x * x / (2 * foot * foot)) : 1 / (1 + x * x / (wide * wide)); }
    return {
      height: height, density: function (x) { return height(x) / (foot * SIDE + wide * Math.PI / 2); }, share: function (x) { return share(x, wide); }, mode: 0,
      edge: function (tall, side) { return side < 0 ? -foot * Math.sqrt(-2 * Math.log(tall)) : Math.max(end, wide * Math.sqrt(1 / tall - 1)); }
    };
  };

  // load(doc): one parsed data file -> { ref_id: Reference }.
  function load(doc) {
    var out = {};
    doc.references.forEach(function (d) { out[d.ref_id] = new Reference(d); });
    return out;
  }

  return {
    Reference: Reference, load: load,
    convert: convert, parseTime: parseTime, formatScore: formatScore,
    ndtr: ndtr, logNdtr: logNdtr, ndtriExp: ndtriExp, countDistribution: countDistribution
  };
});
