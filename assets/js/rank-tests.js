// The 18 tests of "Where Do You Rank?" (/where-do-you-rank/): what each one asks for, how its numbers read, and
// the words around them. No DOM, so tests/rank-tests.test.js can load it. Percentiles come from rank-engine.js.
(function (root, factory) {
  var api = factory(typeof module === "object" && module.exports ? require("./rank-engine.js") : root.BodymathRank);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RankTests = api;
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  // ---------- the tests, in picker order ----------
  // kind: what the entry step shows (lift, weight, reps, time, vo2, bpm, height, ffmi, length).
  // hint: at most two lines at 390px. ask: the sentence before the What If field. than, smaller: the first word of the caption under the chart.
  // toward: which way the first What If goes. first: how far the first What If goes, for a waist, which then heads for the middle. card: the name on the result card. floor: the lowest it suggests. crowd: the people who do this, whom a result is ranked against first. Everyone is one tap away.
  var TESTS = [
    { id: "bench_press", crowd: "lifters", cat: "strength", name: "Bench Press", icon: "bench-press", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I benched", noun: "bench press", eg: [185, 85], egF: [95, 42.5] },
    { id: "squat", crowd: "lifters", cat: "strength", name: "Squat", icon: "squat", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I squatted", noun: "squat", eg: [275, 125], egF: [135, 60] },
    { id: "deadlift", crowd: "lifters", cat: "strength", name: "Deadlift", icon: "deadlift", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I deadlifted", noun: "deadlift", eg: [315, 145], egF: [185, 85] },
    { id: "overhead_press", crowd: "lifters", cat: "strength", name: "Overhead Press", icon: "overhead-press", kind: "lift", cta: "Enter my lift",
      hint: "Use a strict press for up to 12 reps. No need to test your max.", ask: "What if I pressed", noun: "overhead press", eg: [115, 52.5], egF: [65, 30] },
    { id: "push_ups", crowd: "lifters", cat: "strength", name: "Push-Ups", icon: "push-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most push-ups you can do in one set.", ask: "What if I did", eg: [25, 25], egF: [10, 10] },
    { id: "pull_ups", crowd: "lifters", cat: "strength", name: "Pull-Ups", icon: "pull-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most strict pull-ups you can do in one set.", ask: "What if I did", eg: [6, 6], egF: [1, 1] },
    { id: "plank", cat: "strength", name: "Plank", icon: "plank", kind: "time", hours: false, step: 5, cta: "Enter my time",
      hint: "Use your longest forearm plank before your hips drop.", ask: "What if I held", label: "Longest plank", noun: "plank time" },
    { id: "grip_strength", cat: "strength", name: "Grip Strength", icon: "grip-strength", kind: "weight", steps: { imperial: 2, metric: 1 }, cta: "Enter my grip",
      hint: "Use a reading from a grip tester (dynamometer).", ask: "What if I squeezed", label: "Grip strength", card: "Grip", noun: "grip", eg: [90, 41], egF: [55, 25],
      variant: { name: "How was it measured?", options: [["one", "Best one hand"], ["both", "Both hands added"]] } },

    { id: "vo2_max", cat: "cardio", name: "VO\u2082 Max", icon: "vo2-max", kind: "vo2", step: 0.5, cta: "Enter my VO\u2082 max",
      hint: "Use a lab or fitness test result. A watch estimate works too.", ask: "What if my VO\u2082 max was", label: "VO\u2082 max", noun: "VO\u2082 max", eg: [42, 42], egF: [35, 35] },
    { id: "resting_heart_rate", cat: "cardio", name: "Resting Heart Rate", icon: "heart-rate", kind: "bpm", step: 1, cta: "Enter my pulse", than: "Higher", smaller: "Lower", top: "Highest", bottom: "Lowest", toward: -1, floor: 40,
      hint: "Use your pulse after five minutes of sitting still.", ask: "What if my pulse was", label: "Resting pulse", noun: "resting pulse", eg: [68, 68], egF: [72, 72] },
    { id: "one_mile", crowd: "runners", cat: "cardio", name: "Mile Time", icon: "mile", kind: "time", hours: false, step: 5, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best mile.", ask: "What if I ran", label: "Mile time", noun: "mile time" },
    { id: "run_5k", crowd: "runners", cat: "cardio", name: "5K Time", icon: "run-5k", kind: "time", hours: false, step: 10, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best 5K.", ask: "What if I ran", label: "5K time", noun: "5K time" },
    { id: "run_10k", crowd: "runners", cat: "cardio", name: "10K Time", icon: "run-10k", kind: "time", hours: true, step: 30, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best 10K.", ask: "What if I ran", label: "10K time", noun: "10K time" },
    { id: "marathon", crowd: "marathoners", cat: "cardio", name: "Marathon Time", icon: "marathon", kind: "time", hours: true, step: 60, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your official finish time from a marathon.", ask: "What if I ran", label: "Marathon time", noun: "marathon time" },

    { id: "height", cat: "body", name: "Height", icon: "height", kind: "height", steps: { imperial: 1, metric: 1 }, cta: "Enter my height", than: "Taller", top: "Tallest", low: "Shortest",
      hint: "Measure barefoot, standing straight against a wall.", ask: "What if I was", label: "Height", noun: "height" },
    { id: "ffmi", crowd: "lifters", cat: "body", name: "Muscle Mass", called: "FFMI", icon: "ffmi", kind: "ffmi", step: 0.5, cta: "Find my score", than: "More muscular",
      hint: "How much muscle you carry for your height. Your score is called FFMI.", ask: "What if my FFMI was", label: "FFMI", noun: "score (FFMI)" },
    { id: "arm_circumference", cat: "body", name: "Arm Circumference", icon: "arm", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my arm size", than: "Larger", top: "Largest", low: "Smallest",
      hint: "Measure your relaxed upper arm, halfway from shoulder to elbow.", ask: "What if my arm was", label: "Upper arm, relaxed", card: "Arm", noun: "arm measurement", eg: [14, 35], egF: [12, 30] },
    { id: "waist_circumference", cat: "body", name: "Waist Circumference", icon: "waist", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my waist", than: "Larger", top: "Largest", bottom: "Smallest",
      hint: "Measure level with the top of your hip bones, after breathing out.", ask: "What if my waist was", label: "Waist", card: "Waist", first: { "in": 3, cm: 8 }, noun: "waist measurement", smaller: "Smaller", eg: [36, 91], egF: [33, 84] }
  ];
  TESTS.forEach(function (t) { t.icon = "/assets/icons/rank/" + t.icon + ".svg"; });
  var BY_ID = {};
  TESTS.forEach(function (t) { BY_ID[t.id] = t; });
  var CATEGORIES = [["strength", "Strength"], ["cardio", "Cardio"], ["body", "Physique"]];

  // ---------- who a score is ranked against ----------
  // Lifts, reps, muscle and runs open on the people who lift or run (test.crowd), with every adult in the world of the
  // same sex one tap away (Tony, Dec 2026). The other tests only have everyone. The data holds both groups by age too and, for the
  // barbell lifts, by body weight, for "How you stack up".
  function Problem(field, message) { this.field = field; this.message = message; }   // an entry the page has to explain

  // `all`, and the narrower groups by age and by weight class. a: { sex: "m"|"f", variant, among: "" or test.crowd }
  function groups(test, refs, a) {
    var how = test.variant ? test.id + "_" + (test.variant.options.some(function (o) { return o[0] === a.variant; }) ? a.variant : test.variant.options[0][0]) : test.id;
    var list = Object.keys(refs).map(function (k) { return refs[k]; }).filter(function (r) { return r.d.protocol_id === how && r.d.group.sex === (a.sex === "m" ? "male" : "female") && (r.d.group.among || "") === (a.among || ""); });
    function top(r) { var c = r.d.group.bodyweight_class; return parseFloat(c.replace(/[^\d.]/g, "")) + (c.charAt(0) === ">" ? 0.5 : 0); }
    return {
      all: list.filter(function (r) { return r.d.default; })[0],
      age: list.filter(function (r) { return !r.d.default && !r.d.group.bodyweight_class; }).sort(function (x, y) { return x.d.group.age_min - y.d.group.age_min; }),
      weight: list.filter(function (r) { return r.d.group.bodyweight_class; }).sort(function (x, y) { return top(x) - top(y); })
    };
  }
  // The group a visitor is ranked in. Returns a Reference, or throws a Problem naming the field to fix.
  function pickGroup(test, refs, a) {
    if (a.sex !== "m" && a.sex !== "f") throw new Problem("sex", "Choose male or female.");
    return groups(test, refs, a).all;
  }

  // ---------- units ----------
  function unitOf(test, system) {   // the unit a score is typed and shown in; the names are the engine's
    if (test.kind === "lift" || test.kind === "weight") return system === "metric" ? "kg" : "lb";
    if (test.kind === "length" || test.kind === "height") return system === "metric" ? "cm" : "in";
    return { reps: "reps", time: "s", vo2: "ml/kg/min", bpm: "bpm", ffmi: "kg/m2" }[test.kind];
  }
  function stepOf(test, unit) {
    if (test.kind === "lift") return unit === "kg" ? 2.5 : 5;
    if (test.kind === "reps") return 1;
    if (test.steps) return unit === "kg" || unit === "cm" ? test.steps.metric : test.steps.imperial;
    return test.step;
  }
  function round(x, places) { var k = Math.pow(10, places || 0); return Math.round((x + Number.EPSILON) * k) / k; }
  function trim(x, places) { return String(round(x, places)); }

  // ---------- times and heights as people write them ----------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function clock(s) {
    s = Math.round(s);
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? h + ":" + pad(m) + ":" + pad(s % 60) : m + ":" + pad(s % 60);
  }
  // "24:30", "1:02:03" or plain digits read from the right ("2430" = 24:30). Returns seconds or NaN.
  // With `test`, a lone "3" or "25" means what a person would mean by it: 3 hours for a marathon, 25 minutes for a run, and
  // for a plank 3 minutes but 45 seconds.
  function readClock(text, test) {
    var t = String(text).trim().replace(/[.\s]+/g, ":");
    if (test && /^\d{1,2}$/.test(t)) return +t * (test.id === "marathon" && +t < 10 ? 3600 : test.than === "Faster" || +t <= 10 ? 60 : 1);
    if (/^\d{1,6}$/.test(t)) t = t.length < 3 ? "0:" + t : t.replace(/(\d{1,2})(\d{2})$/, "$1:$2").replace(/^(\d+)(\d{2}):/, "$1:$2:");
    if (!/^\d{1,3}(:\d{1,2}){1,2}$/.test(t)) return NaN;
    try { return E.parseTime(t); } catch (e) { return NaN; }
  }
  function feet(inches) {
    var i = round(inches, 1), f = Math.floor(i / 12);
    return f + "'" + trim(i - f * 12, 1) + '"';
  }
  // 6'1", 6 1, 6ft 1in or plain inches ("73"). Returns inches or NaN.
  function readFeet(text) {
    var t = String(text).toLowerCase().replace(/[\u2019\u2032]/g, "'").replace(/[\u201d\u2033]/g, '"').trim();
    var m = t.match(/^(\d)\s*(?:'|ft|feet|\s|-)\s*(\d{1,2}(?:\.\d+)?)?\s*(?:"|''|in|inches)?$/);
    if (m) return +m[2] >= 12 ? NaN : m[1] * 12 + (+m[2] || 0);
    m = t.match(/^(\d{2,3}(?:\.\d+)?)\s*(?:"|in|inches)?$/);
    return m ? +m[1] : /^\d$/.test(t) ? t * 12 : NaN;
  }

  // The number alone ("315", "24:30", 6'1") and with its unit ("315 lb"). VO2 max and FFMI are written without one.
  function number(score, unit) {
    if (unit === "s") return clock(score);
    if (unit === "in" && this === TALL) return feet(score);
    return trim(score, unit === "reps" || unit === "bpm" ? 0 : 1);
  }
  var TALL = {};
  function show(test, score, unit) { return number.call(test.kind === "height" ? TALL : null, score, unit); }
  function suffix(test, unit, score) {
    if (unit === "s" || unit === "ml/kg/min" || unit === "kg/m2" || (test.kind === "height" && unit === "in")) return "";
    return unit === "reps" ? (score === 1 ? "rep" : "reps") : unit;
  }
  function full(test, score, unit) { var u = suffix(test, unit, score); return show(test, score, unit) + (u ? " " + u : ""); }
  // The same on the graph, where there is little room: whole minutes of a marathon as 3:45h, like the 4h and 8h under it.
  function brief(test, score, unit) { return full(test, score, unit).replace(/^(\d+:\d\d):00$/, test.step === 60 ? "$1h" : "$&"); }
  function read(test, text, unit) {   // what someone typed -> a number, or NaN
    if (unit === "s") {
      var s = readClock(text, test);
      return test.hours && s < (test.id === "marathon" ? 7000 : 1500) ? s * 60 : s;      // "3:30" or "330" is hours and minutes for a marathon, and "1:05" is for a 10K
    }
    if (test.kind === "height" && unit === "in") return readFeet(text);
    var t = String(text).replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".").replace(/[a-z\/\u00b2]+\d?\s*$/i, "").trim();
    return /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? parseFloat(t) : NaN;
  }
  // The label over the score: EST 1RM, LB, REPS, TIME...
  function unitLabel(test, unit, estimated, variant) {
    if (test.kind === "lift") return estimated ? "Est 1RM" : "1RM";      // the unit sits beside the number
    if (test.kind === "ffmi") return estimated ? "Est FFMI" : "FFMI";
    if (test.card) return test.card + (test.variant ? variant === "one" ? ", one hand" : ", both hands" : "");
    if (test.kind === "height") return "Height";
    return { lb: "lb", kg: "kg", "in": "in", cm: "cm", reps: "reps", s: "time", bpm: "bpm", "ml/kg/min": "ml/kg/min" }[unit];
  }

  function besideScore(test, unit) { return test.kind === "lift" || test.card || unit === "cm" ? unit : ""; }      // the unit next to the big number, where the label above it is a name

  // ---------- one-rep max: Brzycki, the same formula as the 1-Rep Max and Strength Standards calculators ----------
  function oneRepMax(weight, reps) { return weight * (36 / (37 - reps)); }

  // ---------- checking and stepping a score ----------
  function limits(ref, unit) { var g = ref.d.valid_range; return [E.convert(g[0], ref.unit, unit), E.convert(g[1], ref.unit, unit)]; }
  function rangeText(test, ref, unit) {      // "10 to 1100 lb"
    var g = limits(ref, unit), step = unit === "s" ? 1 : test.kind === "height" ? 1 : g[1] > 100 ? 5 : 1;
    var lo = Math.ceil(g[0] / step - 1e-9) * step, hi = Math.floor(g[1] / step + 1e-9) * step;
    return show(test, lo, unit) + " to " + full(test, hi, unit);
  }
  function rangeMessage(test, ref, unit) { return "Enter a" + (/^[aeiou]/i.test(test.noun) ? "n " : " ") + test.noun + " from " + rangeText(test, ref, unit) + "."; }
  // Throws a Problem on a score that can't be ranked.
  function check(test, ref, score, unit) {
    if (!isFinite(score)) throw new Problem("value", { time: "Enter your time.", reps: "Enter your reps as a whole number. Zero is fine.", height: "Enter your height." }[test.kind] || "Enter your " + test.noun + ".");
    if (test.kind === "reps" && score !== Math.round(score)) throw new Problem("value", "Enter whole reps only.");
    if (test.kind === "bpm" && score !== Math.round(score)) throw new Problem("value", "Enter your pulse as a whole number.");
    var g = limits(ref, unit);
    if (test.kind === "reps" && (score < g[0] || score > g[1])) throw new Problem("value", "Enter from 0 to " + g[1].toLocaleString("en-US") + " reps.");
    if (score < g[0] - 1e-9 || score > g[1] + 1e-9) throw new Problem("value", rangeMessage(test, ref, unit));
    return score;
  }
  function rank(ref, score, unit) {
    var g = ref.d.valid_range, x = E.convert(score, unit, ref.unit);
    var r = ref.scoreToRank(Math.min(g[1], Math.max(g[0], x)));   // the edges survive a trip through pounds
    r.among = ref.d.group.among || "";
    return r;
  }
  // The next step up or down, landing on round numbers (279 goes to 280, not 284). dir: +1 or -1 on the number itself.
  function bump(test, ref, score, unit, dir) {
    var step = stepOf(test, unit), g = limits(ref, unit), k = score / step;
    var next = (dir > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step;
    return next < g[0] - 1e-9 || next > g[1] + 1e-9 ? score : round(next, 4);
  }

  // ---------- the axis, shared by the chart and the slider ----------
  var TICKS = { plain: [1, 2, 5, 10, 20, 25, 50, 100, 150, 200, 250, 300, 500, 1000, 2000], "in": [1, 2, 4, 6, 12, 24], s: [15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600, 7200, 14400] };
  // How far the What If and the chart go: the best (or tallest, or leanest) any human is on record for, as of December
  // 2026, rounded to the next step, so nobody knows a real person who is off the end (Tony). [lowest, highest] for men
  // and women, null where the curve's own end is far enough. Records that are about not stopping (10,507 push-ups, a
  // 9-hour plank) are left out: those tests stop at a great single effort. Sources: tools/rank/README.md.
  var REACH = {
    bench_press: { lb: [[null, 785], [null, 460]], kg: [[null, 355], [null, 210]] },
    squat: { lb: [[null, 1160], [null, 730]], kg: [[null, 525], [null, 332.5]] },
    deadlift: { lb: [[null, 1130], [null, 720]], kg: [[null, 512.5], [null, 325]] },
    overhead_press: { lb: [[null, 530], [null, 275]], kg: [[null, 240], [null, 125]] },
    push_ups: { reps: [[null, 240], [null, 190]] },
    pull_ups: { reps: [[null, 90], [null, 55]] },
    plank: { s: [[null, 1800], [null, 1800]] },
    grip_strength_both: { lb: [[null, 760], [null, 460]], kg: [[null, 344], [null, 208]] },
    grip_strength_one: { lb: [[null, 394], [null, 230]], kg: [[null, 178], [null, 104]] },
    vo2_max: { "ml/kg/min": [[null, 97.5], [null, 82]] },
    resting_heart_rate: { bpm: [[25, null], [25, null]] },
    one_mile: { s: [[222, null], [246, null]] },
    run_5k: { s: [[755, null], [834, null]] },
    run_10k: { s: [[1571, null], [1726, null]] },
    marathon: { s: [[7170, null], [7796, null]] },
    height: { "in": [[40, 107], [40, 97]], cm: [[102, 272], [102, 246]] },
    ffmi: { "kg/m2": [[null, 42], [null, 32]] },
    arm_circumference: { "in": [[null, 25], [null, 22]], cm: [[null, 64], [null, 56]] },
    waist_circumference: { "in": [[22, 80], [21, 80]], cm: [[56, 203], [53, 203]] }
  };
  function reach(ref, unit) { var r = REACH[ref.d.protocol_id][unit][ref.d.group.sex === "male" ? 0 : 1]; return [r[0] === null ? Infinity : r[0], r[1] === null ? -Infinity : r[1]]; }

  // The chart's scale. The records are so far from everybody else that an even scale would squash the hill into a spike,
  // so the hill gets at least HILL of the width on an even scale, and past its foot the scale tightens smoothly all the
  // way to the record. at(v) says how far across a score is (0 to 1, before a "faster is right" scale is turned round)
  // and value(f) is the way back. The marks, the slider and the curve all go by these. It never cuts the drawn hill
  // off, and always includes the scores in `include`.
  var HILL = 0.7, NARROW = 236;      // NARROW: how many px the chart has on a 320px phone, for keeping the numbers under it apart
  function axis(test, ref, unit, include) {
    var hill = scale(test, ref, unit, unit === "s" ? 5 : 6), far = reach(ref, unit), all = [hill.lo, hill.hi, far[0], far[1]].concat((include || []).filter(isFinite));
    var lo = Math.min.apply(null, all.filter(isFinite)), hi = Math.max.apply(null, all.filter(isFinite)), wide = hill.hi - hill.lo, left = hill.lo - lo, right = hi - hill.hi;
    var bend = 0;                    // how quickly the scale tightens past the hill, in the test's unit; 0 where an even scale does
    function drawn(far, k) { return k ? k * Math.log(1 + far / k) : far; }
    if (wide / (hi - lo) < HILL) {
      var a = wide * 1e-6, b = (hi - lo) * 1e3;
      for (var i = 0; i < 80; i++) { bend = Math.sqrt(a * b); if (wide / (wide + drawn(left, bend) + drawn(right, bend)) > HILL) a = bend; else b = bend; }
    }
    var dl = drawn(left, bend), total = dl + wide + drawn(right, bend);
    var ax = {
      lo: lo, hi: hi, own: wide, reversed: ref.direction === "lower_better",      // own: the hill itself, for the size of the first What If
      at: function (v) {
        v = Math.max(lo, Math.min(hi, v));
        return (dl + (v < hill.lo ? -drawn(hill.lo - v, bend) : v > hill.hi ? wide + drawn(v - hill.hi, bend) : v - hill.lo)) / total;
      },
      value: function (f) {
        var d = Math.max(0, Math.min(1, f)) * total - dl;
        function back(x) { return bend ? bend * (Math.exp(x / bend) - 1) : x; }
        return Math.max(lo, Math.min(hi, d < 0 ? hill.lo - back(-d) : d > wide ? hill.hi + back(d - wide) : hill.lo + d));
      }
    };
    ax.ticks = ticks(test, unit, ax, hill, function (most) { return scale(test, ref, unit, most); });
    return ax;
  }
  // The numbers under the chart: even steps under the hill, then rounder ones toward the record, never touching.
  function ticks(test, unit, ax, hill, again) {
    function width(t) { return t.label.length * 7.05; }
    function apart(a, b) { return Math.abs(ax.at(a.value) - ax.at(b.value)) * NARROW >= (width(a) + width(b)) / 2 + 9; }
    var most = unit === "s" || ax.lo < hill.lo || ax.hi > hill.hi ? 5 : 6, list;
    do { list = again(most).ticks; } while (list.some(function (t, i) { return i && !apart(list[i - 1], t); }) && --most > 2);
    var step = list.length > 1 ? list[1].value - list[0].value : 1, all = steps(test, unit).filter(function (s) { return s >= step; });
    [1, -1].forEach(function (way) {
      var from = way > 0 ? list[list.length - 1] : list[0], end = way > 0 ? ax.hi : ax.lo, best = [];
      all.forEach(function (s) {
        var got = [], last = from;
        for (var v = (way > 0 ? Math.floor(from.value / s) + 1 : Math.ceil(from.value / s) - 1) * s; way > 0 ? v <= end + 1e-9 : v >= Math.max(0, end) - 1e-9; v += way * s) {
          var t = { value: v, label: tickLabel(test, v, unit, step) };
          if (apart(last, t)) { got.push(t); last = t; }
        }
        if (even(got, s) && got.length >= best.length) best = got;      // as many as fit, on the roundest step that has them
      });
      list = way > 0 ? list.concat(best) : best.reverse().concat(list);
    });
    return list;
  }
  function even(got, s) { return got.length < 3 || got.every(function (t, i) { return !i || Math.abs(t.value - got[i - 1].value - s) < 1e-9; }); }
  function steps(test, unit) { return unit === "s" ? TICKS.s : unit === "in" && test.kind === "height" ? TICKS["in"] : TICKS.plain; }
  // The hill on its own: where it starts and ends, and up to `most` round numbers along it. A hill that starts close to zero starts at zero.
  function scale(test, ref, unit, most) {
    var bell = ref.bell(), end = function (side) { return E.convert(bell.edge(0.02, side), ref.unit, unit); };
    var lo = end(-1), hi = end(1), list = steps(test, unit), step, a, b, out = [];
    if (unit !== "s" && lo > 0 && lo < (hi - lo) * 0.12) lo = 0;
    for (var i = 0; i < list.length; i++) {
      step = list[i]; a = Math.max(0, Math.ceil(lo / step - 1e-9)); b = Math.floor(hi / step + 1e-9);
      if (b - a + 1 <= (unit === "s" && step >= 3600 && most > 4 ? 7 : most)) break;      // "4h" is short, "45:00" isn't
    }
    for (var k = a; k <= b; k++) out.push({ value: k * step, label: tickLabel(test, k * step, unit, step) });
    return { lo: lo, hi: hi, ticks: out };
  }
  function tickLabel(test, v, unit, step) {
    if (unit === "s") return step >= 3600 ? v / 3600 + "h" : Math.floor(v / 60) + ":" + pad(Math.round(v % 60));   // 75:00 reads better than 1:15:00 here
    return show(test, v, unit);
  }

  // The first What If: 11% of the axis toward a better score, or along the scale when neither way is better. A run
  // is 10% faster instead: the walkers' long tail would make 11% of the axis an absurd jump.
  function firstWhatIf(test, ref, ax, score, unit) {
    var step = stepOf(test, unit), way = test.toward || (ref.direction === "lower_better" ? -1 : 1), g = limits(ref, unit), far = reach(ref, unit);
    if (way > 0 && isFinite(far[1])) g[1] = Math.min(g[1], far[1]);
    if (way < 0 && isFinite(far[0])) g[0] = Math.max(g[0], far[0]);      // never past the best in the world
    if (test.first) way = rank(ref, score, unit).percentile < 50 ? 1 : -1;      // a waist: toward the middle, so nobody slim is told to get smaller
    var move = test.first ? test.first[unit] : Math.max(step, ref.direction === "lower_better" ? score * 0.1 : ax.own * 0.11), v = Math.round((score + way * move) / step) * step;
    if (test.floor && way < 0 && v < test.floor) return round(score + move, 0);      // a pulse of 30 is no goal
    var end = way > 0 ? g[1] : g[0];
    if ((end - score) * way >= (unit === "s" ? 1 : step)) v = way > 0 ? Math.min(v, end) : Math.max(v, end);      // close to the record: the record, not a step back
    else if (v > g[1] || v < g[0] || (v - end) * way > 0) v = Math.round((score - way * move) / step) * step;   // at it or past it: the only way is back
    return round(Math.min(g[1], Math.max(g[0], v)), 4);
  }

  // ---------- percentiles in words ----------
  function ordinal(n) {
    var t = Math.floor(n) === n ? n % 100 : -1;
    return n + (t >= 11 && t <= 13 ? "th" : t < 0 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  }
  // Never "100th": nobody beats the whole group, themselves included.
  function whole(p) { return p >= 99.9 ? 99.9 : p <= 0 ? 0 : Math.max(1, Math.min(99, Math.round(p))); }
  function percentileText(r) { return ordinal(whole(r.percentile)); }
  // The line under the chart: "Better than 65% of people", or "of lifters". Tony wants it this plain on every test;
  // "Data & method" says who they are. `alone` leaves them out, for the chart's spoken description.
  function phrase(test, r, alone) {
    var n = whole(r.percentile), of = alone ? "%" : "% of " + (r.among || "people");
    if (r.worseShare === 0 && r.tiedShare > 0) return "Tied with " + Math.max(1, Math.round(100 * r.tiedShare)) + of;
    if (test.smaller && r.percentile < 50) return test.smaller + " than " + whole(100 * r.betterShare) + of;      // neither end is better: say the side with more people
    if (r.percentile < 0.5) return (test.low || "Lowest") + " 1" + of;
    return (test.than || "Better") + " than " + n + of;
  }
  // Which side of YOU on the chart is the people phrase() counts: "left" (lower, or slower), "right", or "" for nobody.
  function beaten(test, r) {
    if (r.worseShare === 0 && r.tiedShare > 0) return "";
    if (test.smaller && r.percentile < 50) return "right";
    return r.worseShare > 0 ? "left" : "";
  }
  function caption(test, r) { return phrase(test, r).toUpperCase(); }
  // ---------- the What If: how much changes, and what that does to your rank ----------
  // 1560 s to 1400 s on the 5K -> "2:40 faster"
  function difference(test, from, to, unit) {
    var up = to > from, d = round(Math.abs(to - from), 1), k = test.kind;
    if (k === "reps") return d + (up ? " more " : " fewer ") + (d === 1 ? "rep" : "reps");
    if (k === "time") return (d < 60 ? Math.round(d) + " sec" : clock(d)) + (test.than === "Faster" ? (up ? " slower" : " faster") : up ? " longer" : " shorter");
    var u = unit === "ml/kg/min" || unit === "kg/m2" ? "" : " " + unit;
    return d + u + (k === "lift" || k === "weight" ? (up ? " more" : " less") : k === "height" ? (up ? " taller" : " shorter") : k === "length" ? (up ? " larger" : " smaller") : up ? " higher" : " lower");
  }
  // Two ranks side by side, both said the same way: "Top 2%" and "Top 1%" in the top half, "Lowest 0.7%" and "3%" near the
  // bottom (or anywhere in the bottom half where low has a name of its own), otherwise "31st" and "44th" percentile.
  // Under 1% there is one digit that counts
  // (0.4%, 0.03%), rounded away from the end, and it stops at 0.01%: past that nobody can say. -> { from, to, tail }
  function standing(test, now, then) {
    var high = now.percentile >= 50 && then.percentile >= 50;
    function share(p) {            // p = how much of the group they are past; the rest is level with them or further out
      var left = 100 - p;
      return (left >= 1 ? 100 - whole(p) : p < 99.9 ? Math.max(0.2, Math.ceil(left * 10 - 1e-6) / 10) : Math.max(0.01, Math.ceil(left * 100 - 1e-6) / 100)) + "%";
    }
    function past(r) { return 100 * r.betterShare; }
    var low = !high && (test.bottom ? now.percentile < 50 && then.percentile < 50 : past(now) > 90 && past(then) > 90);
    if (!low && !high) return { from: ordinal(whole(now.percentile)), to: ordinal(whole(then.percentile)), tail: " percentile" };
    var word = low ? test.bottom || test.low || "Lowest" : test.top || "Top", a = low ? past(now) : now.percentile, b = low ? past(then) : then.percentile;
    return { word: word, from: word + " " + share(a), to: (word === "Top" ? "Top " : "") + share(b), tail: "" };      // a longer word is said once
  }
  // -> { diff: "2:40 faster", from: "Top 2%", to: "Top 1%" }. `from` is empty when the rank reads the same either way.
  function change(test, ref, score, what, unit) {
    if (Math.abs(what - score) < 0.05) return { diff: "", from: "", to: "Same as your result" };
    var s = standing(test, rank(ref, score, unit), rank(ref, what, unit)), same = s.from.split(" ").pop() === s.to.split(" ").pop();
    return { diff: difference(test, score, what, unit), from: same ? "" : s.from, to: (same ? "Still " + s.from.replace(/^[A-Z]/, function (c) { return c.toLowerCase(); }) : s.to), tail: s.tail };
  }
  function changeText(c) { return (c.diff ? c.diff + ", " : "") + (c.from ? c.from + " to " : "") + c.to + (c.tail || ""); }

  // ---------- the same score against each age band and weight class ----------
  // -> { age: { head, rows }, weight: { head, rows } }, a row being { label, share (0-100), text }.
  // Every row counts the same way round as the main result, so the numbers in a list can be compared.
  function stack(test, refs, a, ref, score, unit) {
    var g = groups(test, refs, a), all = rank(ref, score, unit), tied = all.worseShare === 0 && all.tiedShare > 0, flip = !!test.smaller && all.percentile < 50, out = {};
    var word = tied ? "Tied with" : (flip ? test.smaller : test.than || "Better") + " than";      // zero reps beat nobody: the rows say how many tied, like the card
    ["age", "weight"].forEach(function (by) {
      out[by] = { head: word + " this % of " + (all.among || "people"), rows: g[by].map(function (r, i) {
        var got = rank(r, score, unit), p = tied ? 100 * got.tiedShare : flip ? 100 * got.betterShare : got.percentile;
        return { label: by === "age" ? ages(r.d.group) : weights(g[by], i, unit), share: Math.max(0, Math.min(100, p)), text: (p < 0.5 ? "<1" : whole(p)) + "%" };
      }) };
    });
    return out;
  }
  // "146\u2013163 lb": the class limits (59 kg, 66 kg...) as the body weights they cover
  function weights(list, i, unit) {
    function edge(r) { return Math.round(E.convert(parseFloat(r.d.group.bodyweight_class.replace(/[^\d.]/g, "")), "kg", unit)); }
    return (i === 0 ? "Up to " + edge(list[0]) : i === list.length - 1 ? edge(list[i]) + "+" : edge(list[i - 1]) + "\u2013" + edge(list[i])) + " " + unit;
  }

  // ---------- where the numbers come from ----------
  function ages(g) { return g.age_max === null ? g.age_min + "+" : g.age_min + "\u2013" + g.age_max; }
  var SOURCE_LINE = "Worldwide estimate";
  // How each estimate was made and how far to trust it, for "Data & method". The shares are the model's own
  // (tools/rank/world-params.json); tests/rank-tests.test.js checks them.
  var LIFTERS = "Nobody has tested a random sample of the world on this lift. We count about 6% of men and 3% of women as people who lift regularly. Everyone else is counted at what they\u2019d lift with little or no training, and some, mostly older people, as not able to do it at all.";
  function runners(men, women, time) { return "Hardly anyone has an official time, so we worked these out from fitness tests, walking speeds and timed test runs. We estimate " + men + " men and " + women + " women would take longer than " + time + " or couldn\u2019t finish."; }
  var ABOUT = {
    bench_press: LIFTERS, squat: LIFTERS, deadlift: LIFTERS, overhead_press: LIFTERS,
    push_ups: "We estimate about 3 in 10 men and 8 in 10 women can\u2019t do a full push-up. The studies are mostly of younger adults, so older ages are rougher.",
    pull_ups: "We estimate about 7 in 10 men and 98% of women can\u2019t do a strict pull-up. The studies are mostly of younger adults, so older ages are rougher.",
    plank: "This is one of our rougher estimates. The studies are small and mostly of younger adults.",
    grip_strength: "This is one of our stronger estimates. Grip has been tested on millions of people in dozens of countries.",
    vo2_max: "Based on treadmill and bike tests from richer and poorer countries. People with serious health problems are rarely tested, so we allowed for them.",
    one_mile: runners("1 in 18", "1 in 7", "25 minutes"), run_5k: runners("1 in 12", "1 in 9", "an hour and a half"), run_10k: runners("1 in 10", "1 in 6", "3 hours"),
    marathon: runners("88% of", "96% of", "8 hours") + " This is one of our rougher estimates.",
    height: "This is one of our strongest estimates. Height has been measured in national surveys all over the world.",
    ffmi: "Based on body scans from several countries and how body size differs around the world. Lean mass is everything that isn\u2019t fat, so people who weigh more tend to score higher even if they don\u2019t lift.",
    arm_circumference: "Based on tape measurements and body scans from several parts of the world, and how body size differs around the world. A bigger arm isn\u2019t always a more muscular one.",
    waist_circumference: "Based on tape measurements from national surveys, and how body size differs around the world.",
    resting_heart_rate: "Based on surveys that took people\u2019s pulse while they sat still. A lower resting pulse often goes with being fitter, but some medicines and health conditions lower it too."
  };
  function about(test) { return ABOUT[test.id]; }
  // The second group: who they are and how we know. The shares and counts are the model's own, checked by the same test.
  var CROWD = {
    lifters: { m: "Men around the world who train with weights every week, about 1 in 17 men.", f: "Women around the world who train with weights every week, about 1 in 30 women.", and: " That\u2019s every age and every level, from a few months in to competitors. People who don\u2019t lift are left out." },
    runners: { m: "Men around the world who run every week, about 6% of men.", f: "Women around the world who run every week, about 3% of women.", and: " That\u2019s every age and every level. Most of them never race. People who don\u2019t run are left out." },
    marathoners: { m: "Men who finish a marathon in a year, about 900,000 worldwide.", f: "Women who finish a marathon in a year, about 400,000 worldwide.", and: " People who\u2019ve never run one are left out." }
  };
  function crowdWho(test, sex) { var c = CROWD[test.crowd]; return c[sex] + c.and; }
  function crowdHow(test) {
    if (test.crowd === "marathoners") return "Mostly based on published finish times from the world\u2019s biggest marathons. Smaller races are harder to find results for, so it\u2019s still an estimate.";
    if (test.crowd === "runners") return "Race times are easy to find, but most people who run every week never race. We started from race times and adjusted for that.";
    if (test.kind !== "lift") return "This is one of our rougher estimates. The studies of people who train are small." + (test.id === "ffmi" ? " Lean mass is everything that isn\u2019t fat, so people who weigh more tend to score higher even if they don\u2019t lift." : "");
    return "Nobody has tested a random sample of lifters. Gym members who\u2019ve been tested are a little weaker than most, and people who log their lifts online are stronger than most, so we put lifters between the two." +
      (test.id === "overhead_press" ? "" : " We also checked it against our Strength Standards calculator: an intermediate lifter there beats roughly 8 in 10 lifters their size here.");
  }

  return {
    TESTS: TESTS, BY_ID: BY_ID, CATEGORIES: CATEGORIES, Problem: Problem,
    groups: groups, pickGroup: pickGroup, stack: stack, unitOf: unitOf, stepOf: stepOf, unitLabel: unitLabel, besideScore: besideScore, oneRepMax: oneRepMax,
    clock: clock, readClock: readClock, feet: feet, readFeet: readFeet, show: show, full: full, brief: brief, suffix: suffix, read: read,
    limits: limits, rangeText: rangeText, check: check, rank: rank, bump: bump, axis: axis, reach: reach, firstWhatIf: firstWhatIf,
    ordinal: ordinal, whole: whole, percentileText: percentileText, phrase: phrase, beaten: beaten, caption: caption, change: change, changeText: changeText,
    SOURCE_LINE: SOURCE_LINE, about: about, crowdWho: crowdWho, crowdHow: crowdHow, round: round
  };
});
