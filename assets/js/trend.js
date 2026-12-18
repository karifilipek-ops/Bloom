// Trend weight engine: a local linear trend Kalman filter with a backward (RTS) smoothing pass.
// Pure: no page, storage or clock code. Input weigh-ins are { date: "YYYY-MM-DD", kg }, at most one per calendar
// date, gaps allowed. Dates are plain calendar dates (no times, no time zones): day arithmetic is done on day numbers.
//
// State = [level, rate per day]. Starting at the first weigh-in, step one day at a time up to the LAST weigh-in. Each
// day: predict (level += rate; both drift a little); if that day has a weigh-in, update with it. Then smooth backwards.
// The days after the last weigh-in, up to `today`, are "held": they repeat the last real estimate (held: true) and
// never slide on at the old rate, because nothing was measured on them.
//   - trend weight today      = the filtered level on the last weigh-in (uses only weigh-ins up to today)
//   - chart history           = smoothed levels (revise slightly as new weigh-ins arrive; that's expected)
//   - weekly rate             = filtered rate on the last weigh-in x 7; null once the data is stale (STALE_DAYS)
//   - change over N days      = difference in trend (never in raw weigh-ins), counted back from the last weigh-in
//   - normal swing            = SD of (weigh-in - smoothed trend) over the last 60 weigh-ins, needs at least 10
// One-off spikes (a typo, a scale glitch) are damped: after the first HUBER_WARMUP weigh-ins, a weigh-in more than
// HUBER_K standard deviations from the prediction only counts as if it were HUBER_K away (Huber weighting).
// Nothing here should ever be stored: always recompute from the weigh-ins.
(function (root) {
  "use strict";
  var KG_PER_LB = 0.45359237;

  // Tuning, in pounds (converted to kg below). Measurement noise is the day-to-day scale bounce; the level and rate
  // noise say how fast real body weight and its rate of change can drift.
  var MEASUREMENT_SD_LB = 1.5;
  var LEVEL_SD_LB_PER_DAY = 0.05;
  var RATE_SD_LB_PER_DAY = 0.01;
  var INITIAL_RATE_SD_LB_PER_DAY = 0.15;   // how unsure we are of the starting rate (about ±1 lb/week)

  var R = sq(MEASUREMENT_SD_LB * KG_PER_LB);
  var QL = sq(LEVEL_SD_LB_PER_DAY * KG_PER_LB);
  var QR = sq(RATE_SD_LB_PER_DAY * KG_PER_LB);
  var P0_RATE = sq(INITIAL_RATE_SD_LB_PER_DAY * KG_PER_LB);

  var SWING_WINDOW = 60, SWING_MIN = 10;
  var RATE_MIN_WEIGHINS = 7, RATE_MIN_SPAN_DAYS = 10;
  var STALE_DAYS = 14;                     // more days than this since the last weigh-in: no pace, no predictions

  function sq(x) { return x * x; }
  // "YYYY-MM-DD" <-> day number (days since 1970-01-01 on the calendar; no clocks involved). Impossible dates
  // (2026-02-30, 2026-04-31, 2026-13-01, 2026-00-10) are NaN: the day number must turn back into the same string.
  function dayNum(s) {
    var m = typeof s === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
    if (!m) return NaN;
    var n = Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
    return isFinite(n) && dateStr(n) === s ? n : NaN;
  }
  function validDate(s) { return typeof s === "string" && isFinite(dayNum(s)); }
  function dateStr(n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }

  // Clean input: valid dates and weights only, one per date (the last one given wins), sorted.
  function clean(weighins) {
    var byDay = {};
    (weighins || []).forEach(function (w) {
      var n = dayNum(w && w.date), kg = w && +w.kg;
      if (isFinite(n) && isFinite(kg) && kg > 0) byDay[n] = kg;
    });
    return Object.keys(byDay).map(Number).sort(function (a, b) { return a - b; }).map(function (n) { return { n: n, kg: byDay[n] }; });
  }

  function compute(weighins, opts) {
    opts = opts || {};
    var obs = clean(weighins);
    if (!obs.length) return null;
    var first = obs[0].n, last = obs[obs.length - 1].n;
    var todayN = isFinite(dayNum(opts.today)) ? dayNum(opts.today) : last;
    // the filter and the smoother run over the real days only (first to last weigh-in); a weigh-in dated after
    // today (crossing the date line) just ends the run on that date
    var N = last - first + 1, end = Math.max(todayN, last);
    var y = new Array(N).fill(null);
    obs.forEach(function (o) { y[o.n - first] = o.kg; });

    // forward filter. x = [L, r]; P = [[a, b], [b, c]]
    var xf = [], Pf = [], xp = [], Pp = [];
    var L = obs[0].kg, r = 0, a = R, b = 0, c = P0_RATE, nObs = 1;
    var HK = api.PARAMS.HUBER_K, HW = api.PARAMS.HUBER_WARMUP;
    for (var k = 0; k < N; k++) {
      if (k > 0) {                                   // predict: F = [[1,1],[0,1]], Q = diag(QL, QR)
        L = L + r;
        var a2 = a + 2 * b + c + QL, b2 = b + c, c2 = c + QR;
        a = a2; b = b2; c = c2;
      }
      xp.push([L, r]); Pp.push([a, b, c]);
      if (k > 0 && y[k] != null) {                   // update with the weigh-in (day 0 is the starting point itself)
        var S = a + R, Ka = a / S, Kb = b / S, innov = y[k] - L, lim = HK * Math.sqrt(S);
        nObs++;
        if (nObs > HW && Math.abs(innov) > lim) innov = innov * (lim / Math.abs(innov));   // Huber: damp a far-off weigh-in
        L = L + Ka * innov; r = r + Kb * innov;
        var na = (1 - Ka) * a, nb = (1 - Ka) * b, nc = c - Kb * b;
        a = na; b = nb; c = nc;
      }
      xf.push([L, r]); Pf.push([a, b, c]);
    }

    // backward RTS smoother
    var xs = new Array(N), Ps = new Array(N);
    xs[N - 1] = xf[N - 1].slice(); Ps[N - 1] = Pf[N - 1].slice();
    for (var j = N - 2; j >= 0; j--) {
      var f = Pf[j], p = Pp[j + 1];
      // C = Pf F' inv(Pp_next); Pf F' = [[a+b, b], [b+c, c]]
      var m11 = f[0] + f[1], m12 = f[1], m21 = f[1] + f[2], m22 = f[2];
      var det = p[0] * p[2] - p[1] * p[1];
      if (!(Math.abs(det) > 1e-18)) det = 1e-18;
      var i11 = p[2] / det, i12 = -p[1] / det, i22 = p[0] / det;
      var C11 = m11 * i11 + m12 * i12, C12 = m11 * i12 + m12 * i22, C21 = m21 * i11 + m22 * i12, C22 = m21 * i12 + m22 * i22;
      var dL = xs[j + 1][0] - xp[j + 1][0], dr = xs[j + 1][1] - xp[j + 1][1];
      xs[j] = [xf[j][0] + C11 * dL + C12 * dr, xf[j][1] + C21 * dL + C22 * dr];
      var da = Ps[j + 1][0] - p[0], db = Ps[j + 1][1] - p[1], dc = Ps[j + 1][2] - p[2];
      // P = Pf + C dP C'
      var t11 = C11 * da + C12 * db, t12 = C11 * db + C12 * dc, t21 = C21 * da + C22 * db, t22 = C21 * db + C22 * dc;
      Ps[j] = [f[0] + t11 * C11 + t12 * C12, f[1] + t11 * C21 + t12 * C22, f[2] + t21 * C21 + t22 * C22];
    }

    var days = [];
    for (var d = 0; d < N; d++) {
      days.push({
        date: dateStr(first + d), weighin: y[d],
        filtered: xf[d][0], smoothed: xs[d][0], rate: xs[d][1], filteredRate: xf[d][1], variance: Pf[d][0], held: false
      });
    }
    // held days: from the day after the last weigh-in up to today, the last real estimate, unchanged
    var li = N - 1, Lf = xf[li][0];
    for (var h = last + 1; h <= end; h++) {
      days.push({ date: dateStr(h), weighin: null, filtered: Lf, smoothed: Lf, rate: xs[li][1], filteredRate: xf[li][1], variance: Pf[li][0], held: true });
    }

    // summary (all in kg; kg per week for rates), measured on the last real day
    var lastDay = days[li];
    function changeOver(n) { return li - n >= 0 ? lastDay.filtered - days[li - n].smoothed : null; }
    var resid = [];
    for (var q = N - 1; q >= 0 && resid.length < SWING_WINDOW; q--) if (days[q].weighin != null) resid.push(days[q].weighin - days[q].smoothed);
    var swing = null;
    if (resid.length >= SWING_MIN) {
      var mean = resid.reduce(function (s, v) { return s + v; }, 0) / resid.length;
      swing = Math.sqrt(resid.reduce(function (s, v) { return s + sq(v - mean); }, 0) / (resid.length - 1));
    }
    var span = last - first + 1, rateReady = obs.length >= RATE_MIN_WEIGHINS && span >= RATE_MIN_SPAN_DAYS;
    var daysSince = Math.max(0, todayN - last), stale = daysSince > api.PARAMS.STALE_DAYS;
    var latest = obs[obs.length - 1];
    return {
      days: days,
      trend: lastDay.filtered,
      // callers test weeklyRate != null (not rateReady): it is null until there are enough weigh-ins, and when stale
      weeklyRate: rateReady && !stale ? lastDay.filteredRate * 7 : null,
      rateReady: rateReady,
      rateStale: rateReady && stale,
      weighinsToRate: Math.max(0, RATE_MIN_WEIGHINS - obs.length),
      daysToRate: Math.max(0, RATE_MIN_SPAN_DAYS - span),
      change: { d7: changeOver(7), d30: changeOver(30), d90: changeOver(90), start: lastDay.filtered - days[0].smoothed },
      swing: swing,
      latest: { date: dateStr(latest.n), kg: latest.kg },
      lastDate: dateStr(last), daysSince: daysSince, stale: stale,
      count: obs.length, firstDate: dateStr(first), today: days[days.length - 1].date
    };
  }

  var api = {
    compute: compute, dayNum: dayNum, dateStr: dateStr, validDate: validDate, KG_PER_LB: KG_PER_LB,
    PARAMS: { MEASUREMENT_SD_LB: MEASUREMENT_SD_LB, LEVEL_SD_LB_PER_DAY: LEVEL_SD_LB_PER_DAY, RATE_SD_LB_PER_DAY: RATE_SD_LB_PER_DAY,
              INITIAL_RATE_SD_LB_PER_DAY: INITIAL_RATE_SD_LB_PER_DAY, SWING_WINDOW: SWING_WINDOW, SWING_MIN: SWING_MIN,
              RATE_MIN_WEIGHINS: RATE_MIN_WEIGHINS, RATE_MIN_SPAN_DAYS: RATE_MIN_SPAN_DAYS, STALE_DAYS: STALE_DAYS,
              HUBER_K: 3, HUBER_WARMUP: 5 }   // damping approved by Tony (D31); HUBER_K = Infinity turns it off
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BMTrend = api;
})(this);
