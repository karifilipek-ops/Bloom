// Shared by the measurements panel (profile) and the progress photos page. TEST SITE ONLY features.
// - the measurements we offer, each with ONE way of taking it (a method code saved with every reading), so readings
//   taken differently are never mixed into one chart or change
// - reading body_measurements and the existing weight_log (read only)
// - trend weight on a date, from the site's existing trend engine (trend.js), never a new calculation
(function () {
  var FIELDS = [
    { kind: "waist", label: "Waist", method: "navel", how: "Around your belly button, relaxed, after a normal breath out.",
      help: "Stand tall, feet together. Wrap the tape around your waist at the height of your belly button, level all the way round. Breathe out normally and read it before you breathe in." },
    { kind: "hips", label: "Hips", method: "widest", how: "Around the widest part of your bottom, feet together.",
      help: "Stand with your feet together. Find the widest point of your bottom from the side and keep the tape level all the way round." },
    { kind: "chest", label: "Chest", method: "nipple_line", how: "Across the nipples, arms down, after a normal breath out.",
      help: "Arms relaxed at your sides. Keep the tape level across your back and over the nipples. Read it after a normal breath out." },
    { kind: "arm", label: "Upper arm", sided: true, method: "mid_relaxed", how: "Halfway between shoulder and elbow, arm hanging relaxed.",
      help: "Let the arm hang loose, not flexed. Find the halfway point between the top of the shoulder and the elbow and measure around it, tape level." },
    { kind: "thigh", label: "Thigh", sided: true, method: "mid_relaxed", how: "Halfway between hip crease and kneecap, standing relaxed.",
      help: "Stand with your weight on both feet and the leg relaxed. Find the halfway point between the crease at the top of the leg and the top of the kneecap and measure around it." }
  ];
  var BY = {}; FIELDS.forEach(function (f) { BY[f.kind] = f; });
  var TIPS = [
    "Use a flexible tape, flat against your skin without pulling it tight.",
    "Measure the same spot and the same side each time.",
    "Keep your posture and muscles consistent: relaxed, never flexed.",
    "Try to measure under similar conditions each time, for example in the morning before eating."
  ];
  var CM_PER_IN = 2.54;
  function toUnit(v, from, to) { return from === to ? +v : to === "cm" ? v * CM_PER_IN : v / CM_PER_IN; }
  function round1(v) { return Math.round(v * 10) / 10; }
  function fmt(v) { var r = round1(v); return r.toLocaleString("en-US", { maximumFractionDigits: 1 }); }
  // the same way of taking it: same method, and for limbs the same side
  function sameWay(row, kind, side) {
    var f = BY[kind];
    return row.kind === kind && row.method === f.method && (!f.sided || row.side === side);
  }
  function wayLabel(row) {
    var f = BY[row.kind];
    if (!row.method) return "method not recorded";
    if (f && row.method !== f.method) return "taken a different way";
    return f && f.sided && row.side ? row.side + " side" : "";
  }

  // ---------- reading ----------
  // Every row, page by page (Supabase answers at most 1,000 rows per request), through the shared pager
  // (assets/js/fetch-all.js, loaded by the page before this file). Oldest first.
  function fetchAll() { if (typeof window.BMFetchAll !== "function") throw new Error("fetch-all.js not loaded"); return window.BMFetchAll; }
  function loadMeasurements(A) {
    return A.client().then(function (c) {
      return fetchAll()(function () { return c.from("body_measurements").select("id, kind, measured_on, value, unit, side, method"); }, ["measured_on", "id"]);
    });
  }
  function loadWeights(A) {
    return A.client().then(function (c) {
      return fetchAll()(function () { return c.from("weight_log").select("logged_on, weight, unit"); }, ["logged_on"]);
    });
  }

  // ---------- trend weight on a date (from trend.js) ----------
  // Available only between the first weigh-in and today, and only with a weigh-in on that date or in the 7 days
  // before it: a long gap would mean a predicted value, which isn't shown as if it were a trend.
  function weightIndex(weights, today) {
    var T = window.BMTrend, LB = T ? T.KG_PER_LB : 0.45359237;
    var unit = weights.length ? weights[weights.length - 1].unit : "lb";
    var byDate = {}; weights.forEach(function (w) { byDate[w.logged_on] = w; });
    var r = T && weights.length ? T.compute(weights.map(function (w) { return { date: w.logged_on, kg: w.unit === "kg" ? +w.weight : w.weight * LB }; }), { today: today }) : null;
    var trendBy = {}; if (r) r.days.forEach(function (d) { trendBy[d.date] = d.smoothed; });
    var dates = weights.map(function (w) { return w.logged_on; }).sort();
    function recentWeighin(date) {
      var n = T ? T.dayNum(date) : 0;
      for (var i = dates.length - 1; i >= 0; i--) { if (dates[i] <= date) return n - T.dayNum(dates[i]) <= 7; }
      return false;
    }
    function inUnit(kg) { return unit === "kg" ? kg : kg / LB; }
    return {
      unit: unit,
      // { kind: "trend" | "scale", value (in the person's weight unit), unit } or null
      at: function (date) {
        if (r && trendBy[date] != null && date >= r.firstDate && date <= today && recentWeighin(date)) return { kind: "trend", value: inUnit(trendBy[date]), unit: unit };
        var w = byDate[date];
        if (w) return { kind: "scale", value: toUnitW(+w.weight, w.unit, unit), unit: unit };
        return null;
      },
      trendAt: function (date) {
        return r && trendBy[date] != null && date >= r.firstDate && date <= today && recentWeighin(date) ? inUnit(trendBy[date]) : null;
      }
    };
  }
  function toUnitW(v, from, to) { return from === to ? v : to === "kg" ? v * 0.45359237 : v / 0.45359237; }

  // ---------- dates ----------
  function parseDay(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function dayDiff(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
  function span(days) {
    if (days < 14) return days + (days === 1 ? " day" : " days");
    if (days < 120) return Math.round(days / 7) + " weeks";
    return Math.round(days / 30.44) + " months";
  }
  function signed(v, unit) {
    var r = round1(v);
    if (Math.abs(r) < 0.05) return "no change";
    return (r > 0 ? "+" : "−") + fmt(Math.abs(r)) + " " + unit;
  }

  window.BMBody = { FIELDS: FIELDS, BY: BY, TIPS: TIPS, toUnit: toUnit, round1: round1, fmt: fmt, sameWay: sameWay, wayLabel: wayLabel,
    loadMeasurements: loadMeasurements, loadWeights: loadWeights, weightIndex: weightIndex, parseDay: parseDay, dayDiff: dayDiff, span: span, signed: signed };
})();
