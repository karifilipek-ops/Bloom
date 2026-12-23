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
  // toward: which way the first What If goes. crowd: the people who do this, whom a result is ranked against first. Everyone is one tap away.
  var TESTS = [
    { id: "bench_press", crowd: "lifters", cat: "strength", name: "Bench Press", icon: "bench-press", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I benched", noun: "bench press", eg: [185, 85] },
    { id: "squat", crowd: "lifters", cat: "strength", name: "Squat", icon: "squat", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I squatted", noun: "squat", eg: [275, 125] },
    { id: "deadlift", crowd: "lifters", cat: "strength", name: "Deadlift", icon: "deadlift", kind: "lift", cta: "Enter my lift",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I deadlifted", noun: "deadlift", eg: [315, 145] },
    { id: "overhead_press", crowd: "lifters", cat: "strength", name: "Overhead Press", icon: "overhead-press", kind: "lift", cta: "Enter my lift",
      hint: "Use a strict press for up to 12 reps. No need to test your max.", ask: "What if I pressed", noun: "overhead press", eg: [115, 52.5] },
    { id: "push_ups", crowd: "lifters", cat: "strength", name: "Push-Ups", icon: "push-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most push-ups you can do in one set.", ask: "What if I did", eg: [25, 25] },
    { id: "pull_ups", crowd: "lifters", cat: "strength", name: "Pull-Ups", icon: "pull-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most strict pull-ups you can do in one set. Zero counts.", ask: "What if I did", eg: [6, 6] },
    { id: "plank", cat: "strength", name: "Plank", icon: "plank", kind: "time", hours: false, step: 5, cta: "Enter my time",
      hint: "Use your longest forearm plank before your hips drop.", ask: "What if I held", label: "Longest plank", noun: "plank time" },
    { id: "grip_strength", cat: "strength", name: "Grip Strength", icon: "grip-strength", kind: "weight", steps: { imperial: 2, metric: 1 }, cta: "Enter my grip",
      hint: "Use a grip tester (dynamometer) reading from one or both hands.", ask: "What if I squeezed", label: "Grip strength", noun: "grip", eg: [180, 82],
      variant: { name: "How was it measured?", options: [["both", "Both hands added"], ["one", "Best one hand"]] } },

    { id: "vo2_max", cat: "cardio", name: "VO\u2082 Max", icon: "vo2-max", kind: "vo2", step: 0.5, cta: "Enter my VO\u2082 max",
      hint: "Use a lab or fitness test result. A watch estimate works too.", ask: "What if my VO\u2082 max was", label: "VO\u2082 max", noun: "VO\u2082 max", eg: [42, 42] },
    { id: "resting_heart_rate", cat: "cardio", name: "Resting Heart Rate", icon: "heart-rate", kind: "bpm", step: 1, cta: "Enter my pulse", than: "Higher", smaller: "Lower", top: "Highest", bottom: "Lowest", toward: -1,
      hint: "Use your pulse after five minutes of sitting still.", ask: "What if my pulse was", label: "Resting pulse", noun: "resting pulse", eg: [68, 68] },
    { id: "one_mile", crowd: "runners", cat: "cardio", name: "Mile Time", icon: "mile", kind: "time", hours: false, step: 5, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best measured mile. Walking some of it is fine.", ask: "What if I ran", label: "Mile time", noun: "mile time" },
    { id: "run_5k", crowd: "runners", cat: "cardio", name: "5K Time", icon: "run-5k", kind: "time", hours: false, step: 10, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best 5K. Walking some of it is fine.", ask: "What if I ran", label: "5K time", noun: "5K time" },
    { id: "run_10k", crowd: "runners", cat: "cardio", name: "10K Time", icon: "run-10k", kind: "time", hours: true, step: 30, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your best 10K. Walking some of it is fine.", ask: "What if I ran", label: "10K time", noun: "10K time" },
    { id: "marathon", crowd: "marathoners", cat: "cardio", name: "Marathon Time", icon: "marathon", kind: "time", hours: true, step: 60, cta: "Enter my time", than: "Faster", low: "Slowest",
      hint: "Use your official finish time from a marathon.", ask: "What if I ran", label: "Marathon time", noun: "marathon time" },

    { id: "height", cat: "body", name: "Height", icon: "height", kind: "height", steps: { imperial: 1, metric: 1 }, cta: "Enter my height", than: "Taller", top: "Tallest", low: "Shortest",
      hint: "Measure barefoot, standing straight against a wall.", ask: "What if I was", label: "Height", noun: "height" },
    { id: "ffmi", crowd: "lifters", cat: "body", name: "Muscle Mass", called: "FFMI", icon: "ffmi", kind: "ffmi", step: 0.5, cta: "Find my score", than: "More muscular",
      hint: "How much muscle you carry for your height. Your score is called FFMI.", ask: "What if my FFMI was", label: "FFMI", noun: "score (FFMI)" },
    { id: "arm_circumference", cat: "body", name: "Arm Circumference", icon: "arm", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my arm size", than: "Larger", top: "Largest", low: "Smallest",
      hint: "Measure your relaxed upper arm, halfway from shoulder to elbow.", ask: "What if my arm was", label: "Upper arm, relaxed", noun: "arm measurement", eg: [14, 35] },
    { id: "waist_circumference", cat: "body", name: "Waist Circumference", icon: "waist", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my waist", than: "Larger", top: "Largest", bottom: "Smallest", toward: -1,
      hint: "Measure level with the top of your hip bones, after breathing out.", ask: "What if my waist was", label: "Waist", noun: "waist measurement", smaller: "Smaller", eg: [36, 91] }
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
  function readClock(text) {
    var t = String(text).trim().replace(/[.\s]+/g, ":");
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
    if (unit === "s") return readClock(text);
    if (test.kind === "height" && unit === "in") return readFeet(text);
    var t = String(text).replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".").replace(/[a-z\/\u00b2]+\d?\s*$/i, "").trim();
    return /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? parseFloat(t) : NaN;
  }
  // The label over the score: EST 1RM, LB, REPS, TIME...
  function unitLabel(test, unit, estimated) {
    if (test.kind === "lift") return estimated ? "Est 1RM" : "1RM";      // the unit sits beside the number
    if (test.kind === "ffmi") return estimated ? "Est FFMI" : "FFMI";
    return test.kind === "height" && unit === "in" ? "Height" : { lb: "lb", kg: "kg", "in": "in", cm: "cm", reps: "reps", s: "time", bpm: "bpm", "ml/kg/min": "ml/kg/min" }[unit];
  }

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
  // How far the What If and the chart go: what the best (or tallest, or leanest) people in the world really reach, just past
  // the record as of December 2026, so nobody knows a real person who is off the end. [lowest, highest] for men and women,
  // null where the curve's own end is far enough. Bench, squat and deadlift for men are Tony's own numbers. Endless-set
  // stunts (10,507 push-ups, a 9-hour plank) are left out: these are one hard set. Sources: tools/rank/README.md.
  var REACH = {
    bench_press: { lb: [[null, 550], [null, 460]], kg: [[null, 250], [null, 210]] },
    squat: { lb: [[null, 850], [null, 730]], kg: [[null, 385], [null, 335]] },
    deadlift: { lb: [[null, 1000], [null, 660]], kg: [[null, 455], [null, 300]] },
    overhead_press: { lb: [[null, 480], [null, 275]], kg: [[null, 220], [null, 125]] },
    push_ups: { reps: [[null, 250], [null, 200]] },
    pull_ups: { reps: [[null, 100], [null, 60]] },
    plank: { s: [[null, 1200], [null, 1200]] },
    grip_strength_both: { lb: [[null, 530], [null, 400]], kg: [[null, 240], [null, 180]] },
    grip_strength_one: { lb: [[null, 264], [null, 200]], kg: [[null, 120], [null, 90]] },
    vo2_max: { "ml/kg/min": [[null, 100], [null, 85]] },
    resting_heart_rate: { bpm: [[25, 110], [25, 110]] },
    one_mile: { s: [[220, null], [245, null]] },
    run_5k: { s: [[750, null], [830, null]] },
    run_10k: { s: [[1560, null], [1710, null]] },
    marathon: { s: [[7140, null], [7740, null]] },
    height: { "in": [[48, 99], [46, 89]], cm: [[122, 252], [117, 226]] },
    ffmi: { "kg/m2": [[null, 42], [null, 30]] },
    arm_circumference: { "in": [[null, 23], [null, 20]], cm: [[null, 58], [null, 51]] },
    waist_circumference: { "in": [[24, 75], [22, 75]], cm: [[61, 190], [56, 190]] }
  };
  function reach(ref, unit) { var r = REACH[ref.d.protocol_id][unit][ref.d.group.sex === "male" ? 0 : 1]; return [r[0] === null ? Infinity : r[0], r[1] === null ? -Infinity : r[1]]; }

  // Runs from the slowest or lightest to the best in the world, never cuts the drawn hill off, and always includes the scores in `include`.
  function axis(test, ref, unit, include) {
    var own = scale(test, ref, unit, include, [Infinity, -Infinity]), all = scale(test, ref, unit, include, reach(ref, unit));
    all.own = own.hi - own.lo;       // the width of the hill itself, for the size of the first What If
    return all;
  }
  function scale(test, ref, unit, include, far) {
    var slowFirst = ref.direction === "lower_better";
    var bell = ref.bell(), end = function (side) { return E.convert(bell.edge(0.02, side), ref.unit, unit); };
    var lo = end(-1), hi = end(1), low = Infinity, high = -Infinity;
    (include || []).forEach(function (v) { if (isFinite(v)) { low = Math.min(low, v); high = Math.max(high, v); } });
    var ends = [far[0] < Math.min(lo, low), far[1] > Math.max(hi, high)];      // the scale stops exactly at the best in the world, not at the next round number
    lo = Math.min(lo, low, far[0]); hi = Math.max(hi, high, far[1]);
    var list = unit === "s" ? TICKS.s : unit === "in" && test.kind === "height" ? TICKS["in"] : TICKS.plain, most = unit === "s" ? 5 : 6, step, a, b;
    for (var i = 0; i < list.length; i++) {
      step = list[i]; a = unit === "s" ? Math.ceil(lo / step) : Math.max(0, Math.round(lo / step)); b = unit === "s" ? Math.floor(hi / step) : Math.round(hi / step);
      if (b - a + 1 <= (unit === "s" && step >= 3600 ? 7 : most)) break;      // "4h" is short, "45:00" isn't
    }
    if (b === a) b++;
    while ((a - 0.25) * step > low && a > 0) a--;
    while ((b + 0.25) * step < high) b++;
    var from = Math.min(lo, Math.max(0, (a - 0.25) * step)), to = Math.max(hi, (b + 0.25) * step), ticks = [];
    if (unit === "s") { from = Math.min(lo, Math.max(0, low - (hi - lo) * 0.03)); to = Math.max(hi, high + (hi - lo) * 0.03); }      // round hours are too far apart to start and end on
    if (ends[0]) from = lo;
    if (ends[1]) to = hi;
    for (var k = a; k <= b; k++) if (k * step >= from - 1e-9 && k * step <= to + 1e-9) ticks.push({ value: k * step, label: tickLabel(test, k * step, unit, step) });
    if (ticks.length > most + 2) ticks = ticks.filter(function (t, n) { return n % 2 === 0; });
    return { lo: from, hi: to, ticks: ticks, reversed: slowFirst };
  }
  function tickLabel(test, v, unit, step) {
    if (unit === "s") return step >= 3600 ? v / 3600 + "h" : Math.floor(v / 60) + ":" + pad(Math.round(v % 60));   // 75:00 reads better than 1:15:00 here
    return show(test, v, unit);
  }

  // The first What If: 11% of the axis toward a better score, or along the scale when neither way is better. A run
  // is 10% faster instead: the walkers' long tail would make 11% of the axis an absurd jump.
  function firstWhatIf(test, ref, ax, score, unit) {
    var step = stepOf(test, unit), way = test.toward || (ref.direction === "lower_better" ? -1 : 1), g = limits(ref, unit), far = reach(ref, unit);
    if (way > 0 && score <= far[1]) g[1] = Math.min(g[1], far[1]);
    if (way < 0 && score >= far[0] && isFinite(far[0])) g[0] = Math.max(g[0], far[0]);      // never past the best in the world
    var move = Math.max(step, ref.direction === "lower_better" ? score * 0.1 : ax.own * 0.11), v = Math.round((score + way * move) / step) * step;
    if (v > g[1] || v < g[0]) v = Math.round((score - way * move) / step) * step;   // no room that way: go the other way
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
    if (test.kind !== "lift") return "This is one of our rougher estimates. The studies of people who train are small.";
    return "Nobody has tested a random sample of lifters. Gym members who\u2019ve been tested are a little weaker than most, and people who log their lifts online are stronger than most, so we put lifters between the two." +
      (test.id === "overhead_press" ? "" : " We also checked it against our Strength Standards calculator: an intermediate lifter there beats roughly 8 in 10 lifters their size here.");
  }

  return {
    TESTS: TESTS, BY_ID: BY_ID, CATEGORIES: CATEGORIES, Problem: Problem,
    groups: groups, pickGroup: pickGroup, stack: stack, unitOf: unitOf, stepOf: stepOf, unitLabel: unitLabel, oneRepMax: oneRepMax,
    clock: clock, readClock: readClock, feet: feet, readFeet: readFeet, show: show, full: full, brief: brief, suffix: suffix, read: read,
    limits: limits, rangeText: rangeText, check: check, rank: rank, bump: bump, axis: axis, reach: reach, firstWhatIf: firstWhatIf,
    ordinal: ordinal, whole: whole, percentileText: percentileText, phrase: phrase, caption: caption, change: change, changeText: changeText,
    SOURCE_LINE: SOURCE_LINE, about: about, crowdWho: crowdWho, crowdHow: crowdHow, round: round
  };
});
