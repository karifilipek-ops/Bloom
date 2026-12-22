// The 19 tests of "Where Do You Rank?" (/where-do-you-rank/): what each one asks for, how its numbers read, and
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
  // compare: which narrower groups the data has ("age", "class"). toward: which way the first What If goes.
  var TESTS = [
    { id: "bench_press", cat: "strength", name: "Bench Press", icon: "/assets/icons/1rm.svg", kind: "lift", cta: "Enter my lift", compare: ["age", "class"], all: "All lifters",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I benched", noun: "bench press", eg: [185, 85] },
    { id: "squat", cat: "strength", name: "Squat", icon: "squat", kind: "lift", cta: "Enter my lift", compare: ["age", "class"], all: "All lifters",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I squatted", noun: "squat", eg: [275, 125] },
    { id: "deadlift", cat: "strength", name: "Deadlift", icon: "deadlift", kind: "lift", cta: "Enter my lift", compare: ["age", "class"], all: "All lifters",
      hint: "Use any weight for up to 12 reps. No need to test your max.", ask: "What if I deadlifted", noun: "deadlift", eg: [315, 145] },
    { id: "overhead_press", cat: "strength", name: "Overhead Press", icon: "overhead-press", kind: "lift", cta: "Enter my lift", compare: ["class"], all: "All lifters",
      hint: "Use a strict press for up to 12 reps. No need to test your max.", ask: "What if I pressed", noun: "overhead press", eg: [115, 52.5] },
    { id: "push_ups", cat: "strength", name: "Push-Ups", icon: "push-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most push-ups you can do in one set.", ask: "What if I did", eg: [25, 25] },
    { id: "pull_ups", cat: "strength", name: "Pull-Ups", icon: "pull-ups", kind: "reps", cta: "Enter my reps",
      hint: "Use the most strict pull-ups you can do in one set. Zero counts.", ask: "What if I did", eg: [6, 6] },
    { id: "plank", cat: "strength", name: "Plank", icon: "plank", kind: "time", hours: false, step: 5, cta: "Enter my time",
      hint: "Use your longest forearm plank before your hips drop.", ask: "What if I held", label: "Longest plank", noun: "plank time" },
    { id: "grip_strength", cat: "strength", name: "Grip Strength", icon: "grip-strength", kind: "weight", steps: { imperial: 2, metric: 1 }, cta: "Enter my grip", compare: ["age"],
      hint: "Use a grip tester (dynamometer) reading from one or both hands.", ask: "What if I squeezed", label: "Grip strength", noun: "grip", eg: [180, 82],
      variant: { name: "How was it measured?", options: [["both", "Both hands added"], ["one", "Best one hand"]] } },

    { id: "vo2_max", cat: "cardio", name: "VO\u2082 Max", icon: "/assets/icons/vo2.svg", kind: "vo2", step: 0.5, cta: "Enter my VO\u2082 max", needAge: true,
      hint: "Use a lab or fitness-test result. Watch numbers don\u2019t compare.", ask: "What if my VO\u2082 max was", label: "VO\u2082 max", noun: "VO\u2082 max", eg: [42, 42],
      variant: { name: "How was it measured?", options: [["step", "Step test"], ["treadmill", "Treadmill estimate"], ["lab", "Lab test"]] } },
    { id: "resting_heart_rate", cat: "cardio", name: "Resting Heart Rate", icon: "heart-rate", kind: "bpm", step: 1, cta: "Enter my pulse", compare: ["age"], than: "Higher", smaller: "Lower", toward: -1,
      hint: "Use your pulse after five minutes of sitting still.", ask: "What if my pulse was", label: "Resting pulse", noun: "resting pulse", eg: [68, 68] },
    { id: "one_mile", cat: "cardio", name: "Mile Time", icon: "mile", kind: "time", hours: false, step: 5, cta: "Enter my time", than: "Faster",
      hint: "Use your best measured mile, run flat out.", ask: "What if I ran", label: "Mile time", noun: "mile time",
      variant: { name: "Did you run it all?", options: [["ran", "Ran it all"], ["mixed", "Walked some"]] } },
    { id: "run_5k", cat: "cardio", name: "5K Time", icon: "run-5k", kind: "time", hours: false, step: 10, cta: "Enter my time", compare: ["age"], all: "All runners", than: "Faster",
      hint: "Use your official net time from a road 5K.", ask: "What if I ran", label: "5K time", noun: "5K time" },
    { id: "run_10k", cat: "cardio", name: "10K Time", icon: "run-10k", kind: "time", hours: true, step: 30, cta: "Enter my time", compare: ["age"], all: "All runners", than: "Faster",
      hint: "Use your official net time from a road 10K.", ask: "What if I ran", label: "10K time", noun: "10K time" },
    { id: "marathon", cat: "cardio", name: "Marathon Time", icon: "marathon", kind: "time", hours: true, step: 60, cta: "Enter my time", compare: ["age"], all: "All runners", than: "Faster",
      hint: "Use your official net time from a marathon.", ask: "What if I ran", label: "Marathon time", noun: "marathon time" },

    { id: "height", cat: "body", name: "Height", icon: "height", kind: "height", steps: { imperial: 1, metric: 1 }, cta: "Enter my height", compare: ["age"], than: "Taller",
      hint: "Measure barefoot, standing straight against a wall.", ask: "What if I was", label: "Height", noun: "height" },
    { id: "ffmi", cat: "body", name: "FFMI", icon: "ffmi", kind: "ffmi", step: 0.5, cta: "Enter my FFMI", compare: ["age"], than: "Higher",
      hint: "Lean mass relative to height. Fairer for comparing tall and short people.", ask: "What if my FFMI was", label: "FFMI", noun: "FFMI", eg: [20, 20],
      variant: { name: "What do you have?", options: [["known", "My FFMI"], ["work", "Fat-free mass"]] } },
    { id: "arm_circumference", cat: "body", name: "Arm Circumference", icon: "arm", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my arm size", compare: ["age"], than: "Larger",
      hint: "Measure your relaxed upper arm, halfway from shoulder to elbow.", ask: "What if my arm was", label: "Upper arm, relaxed", noun: "arm measurement", eg: [14, 35] },
    { id: "waist_circumference", cat: "body", name: "Waist Circumference", icon: "waist", kind: "length", steps: { imperial: 0.5, metric: 1 }, cta: "Enter my waist", compare: ["age"], than: "Larger", toward: -1,
      hint: "Measure level with the top of your hip bones, after breathing out.", ask: "What if my waist was", label: "Waist", noun: "waist measurement", smaller: "Smaller", eg: [36, 91] },
    { id: "lean_body_mass", cat: "body", name: "Lean Body Mass", icon: "lean-body-mass", kind: "weight", steps: { imperial: 1, metric: 0.5 }, cta: "Enter my lean mass", compare: ["age"], than: "More lean mass",
      hint: "Your total weight minus fat. Taller people usually have more.", ask: "What if I had", label: "Lean mass", noun: "lean mass", eg: [135, 61],
      variant: { name: "Does it include bone?", options: [["ffm", "Bone included"], ["lst", "No bone"]] } }
  ];
  TESTS.forEach(function (t) { if (t.icon.charAt(0) !== "/") t.icon = "/assets/icons/rank/" + t.icon + ".svg"; if (!t.compare) t.compare = []; });
  var BY_ID = {};
  TESTS.forEach(function (t) { BY_ID[t.id] = t; });
  var CATEGORIES = [["strength", "Strength"], ["cardio", "Cardio"], ["body", "Physique"]];

  // The research package marks this group HOLD ("Do not launch"): one published fact about 147 recruits, with the
  // spread borrowed from Chinese male students. Take it off the list only if the package is updated.
  var HELD = ["pull_ups.lerecruit_pullups.female_18-plus"];

  // ---------- which groups each test uses ----------
  // One list of cohorts per answer to the test's extra question ("" = no extra question). The rest of the package's
  // groups (worldwide lifters, Canadian grip, the 1999-2008 pulse table, Norwegian conscripts) stay unused.
  var COHORTS = {
    bench_press: { "": ["oplusa_bench_press"] }, squat: { "": ["oplusa_squat"] }, deadlift: { "": ["oplusa_deadlift"] }, overhead_press: { "": ["fv_ohp"] },
    push_ups: { "": ["firefighter_pushups", "college_pushups"] }, pull_ups: { "": ["cnssch19_pullups", "lerecruit_pullups"] }, plank: { "": ["strand_plank"] },
    grip_strength: { both: ["nhanes1114_grip_combined"], one: ["nhanes1114_grip_best"] },
    vo2_max: { step: ["chms5_vo2"], treadmill: ["nhanes9904_vo2"], lab: ["friend15_vo2"] },
    resting_heart_rate: { "": ["nhanes2123_pulse"] }, one_mile: { ran: ["oru_mile"], mixed: ["oru_mile"] },
    run_5k: { "": ["cb17_5k"] }, run_10k: { "": ["mcmtt_10k"] }, marathon: { "": ["nyc19_marathon"] },
    height: { "": ["nhanes2123_height"] }, ffmi: { known: ["nhanes1114_ffmi", "nhanes9906_ffmi"], work: ["nhanes1114_ffmi", "nhanes9906_ffmi"] },
    arm_circumference: { "": ["nhanes2123_arm"] }, waist_circumference: { "": ["nhanes2123_waist"] },
    lean_body_mass: { ffm: ["nhanes1114_ffm", "nhanes9906_ffm"], lst: ["nhanes1114_lst"] }
  };

  function Problem(field, message) { this.field = field; this.message = message; }   // an entry the page has to explain

  // The one group a visitor is compared with. a: { sex: "m"|"f", compare: "all"|"age"|"class", age, bodyweightKg, variant }.
  // Returns a Reference, or throws a Problem naming the field to fix.
  function pickGroup(test, refs, a) {
    var sex = a.sex === "m" ? "male" : a.sex === "f" ? "female" : null;
    if (!sex) throw new Problem("sex", "Choose male or female.");
    var cohorts = COHORTS[test.id][a.variant || ""] || COHORTS[test.id][test.variant ? test.variant.options[0][0] : ""];
    var compare = test.needAge ? "age" : test.compare.indexOf(a.compare) >= 0 ? a.compare : "all";
    var list = Object.keys(refs).map(function (k) { return refs[k]; }).filter(function (r) {
      var g = r.d.group;
      return cohorts.indexOf(r.d.cohort_id) >= 0 && g.sex === sex && (test.id !== "one_mile" || g.mode === (a.variant === "mixed" ? "ran_or_walked" : "ran"));
    });
    function width(r) { return (r.d.group.age_max === null ? 200 : r.d.group.age_max) - (r.d.group.age_min || 0); }
    // widest group first: the package's own default (18+, or 18-59 for the DXA scans), then the age bands
    var open = list.filter(function (r) { return !r.d.group.bodyweight_class; }).sort(function (x, y) { return x.d.group.age_min - y.d.group.age_min || width(y) - width(x); });
    var out;
    if (compare === "class") {
      if (!(a.bodyweightKg > 0)) throw new Problem("bodyweight", "Enter your body weight to find your weight class.");
      var cls = E.bodyweightClass(sex, a.bodyweightKg);
      out = list.filter(function (r) { return r.d.group.bodyweight_class === cls; })[0];
      if (!out) throw new Problem("bodyweight", "There\u2019s no data for that weight class.");
    } else if (compare === "age") {
      if (!(a.age >= 0)) throw new Problem("age", "Enter your age.");
      var bandsOnly = test.id === "vo2_max" && a.variant !== "treadmill";   // these two tables have no all-ages group
      var narrow = bandsOnly ? open : open.slice(1);
      out = narrow.filter(function (r) { var g = r.d.group; return a.age >= g.age_min && (g.age_max === null || a.age <= g.age_max); })
        .sort(function (x, y) { return width(x) - width(y); })[0];
      if (!out) {
        var lo = Math.min.apply(null, narrow.map(function (r) { return r.d.group.age_min; }));
        var hi = Math.max.apply(null, narrow.map(function (r) { return r.d.group.age_max === null ? 999 : r.d.group.age_max; }));
        throw new Problem("age", "This comparison covers " + (sex === "male" ? "men" : "women") + " " + (hi === 999 ? lo + " and over" : lo + " to " + hi) + "." +
          (test.needAge ? "" : " Choose \u201c" + (allLabel(test, open[0]).toLowerCase()) + "\u201d instead."));
      }
    } else out = open[0];
    if (!out || HELD.indexOf(out.id) >= 0) throw new Problem("sex", test.id !== "pull_ups" || sex === "male" ? "This comparison isn\u2019t available right now. Try another test." : "There isn\u2019t a trustworthy women\u2019s pull-up group yet, so we don\u2019t rank it. Try Push-Ups instead.");
    return out;
  }
  function allLabel(test, ref) {   // the button for the widest group
    if (test.all) return test.all;
    var g = ref && ref.d.group;
    return g && g.age_max !== null ? "Ages " + g.age_min + "\u2013" + g.age_max : "All adults";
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
  function read(test, text, unit) {   // what someone typed -> a number, or NaN
    if (unit === "s") return readClock(text);
    if (test.kind === "height" && unit === "in") return readFeet(text);
    var t = String(text).replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".").replace(/[a-z\/\u00b2]+\d?\s*$/i, "").trim();
    return /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? parseFloat(t) : NaN;
  }
  // The label over the score: EST 1RM, LB, REPS, TIME...
  function unitLabel(test, unit, estimated) {
    if (test.kind === "lift") return estimated ? "Est 1RM" : "1RM";      // the unit sits beside the number
    return test.kind === "height" && unit === "in" ? "Height" : { lb: "lb", kg: "kg", "in": "in", cm: "cm", reps: "reps", s: "time", bpm: "bpm", "ml/kg/min": "ml/kg/min", "kg/m2": "kg/m\u00b2" }[unit];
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
  function rangeMessage(test, ref, unit) { return "Enter a " + test.noun + " from " + rangeText(test, ref, unit) + "."; }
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
    return ref.scoreToRank(Math.min(g[1], Math.max(g[0], x)));   // the edges survive a trip through pounds
  }
  // The next step up or down, landing on round numbers (279 goes to 280, not 284). dir: +1 or -1 on the number itself.
  function bump(test, ref, score, unit, dir) {
    var step = stepOf(test, unit), g = limits(ref, unit), k = score / step;
    var next = (dir > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step;
    return next < g[0] - 1e-9 || next > g[1] + 1e-9 ? score : round(next, 4);
  }

  // ---------- the axis, shared by the chart and the slider ----------
  var TICKS = { plain: [1, 2, 5, 10, 20, 25, 50, 100, 150, 200, 250, 300, 500, 1000, 2000], "in": [1, 2, 4, 6, 12, 24], s: [15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600, 7200, 14400] };
  // Runs until the drawn hill has come down on both sides, so no curve is ever cut off, and always includes the scores in `include`.
  function axis(test, ref, unit, include) {
    var slowFirst = ref.direction === "lower_better";
    var bell = ref.bell(), end = function (side) { return E.convert(bell.edge(0.02, side), ref.unit, unit); };
    var lo = end(-1), hi = end(1), low = Infinity, high = -Infinity;
    (include || []).forEach(function (v) { if (isFinite(v)) { low = Math.min(low, v); high = Math.max(high, v); } });
    lo = Math.min(lo, low); hi = Math.max(hi, high);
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
    var step = stepOf(test, unit), way = test.toward || (ref.direction === "lower_better" ? -1 : 1), g = limits(ref, unit);
    var move = Math.max(step, ref.direction === "lower_better" ? score * 0.1 : (ax.hi - ax.lo) * 0.11), v = Math.round((score + way * move) / step) * step;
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
  // Who they are, as people: "male powerlifters", "U.S. women your age", "men in this race". A picture that gets shared is
  // read by someone else, so there it says which age or class ("30-39") instead of "your age". Short enough for one line.
  var PEOPLE = {   // cohort -> [men, women, what follows "your age"]
    oplusa: ["male powerlifters", "female powerlifters"], fv_ohp: ["male lifters", "female lifters"],
    firefighter_pushups: ["male firefighters"], college_pushups: ["", "college women"], cnssch19_pullups: ["male students in China"], lerecruit_pullups: ["", "female police recruits"],
    strand_plank: ["college men", "college women"], oru_mile: ["college men", "college women"], chms5_vo2: ["Canadian men", "Canadian women"], friend15_vo2: ["lab-tested men", "lab-tested women"],
    cb17_5k: ["men", "women", " in this race"], mcmtt_10k: ["men", "women", " in this race"], nyc19_marathon: ["men", "women", " in this race"], nhanes: ["U.S. men", "U.S. women"]
  };
  function people(test, ref, shared) {
    var g = ref.d.group, id = ref.d.cohort_id, w = PEOPLE[id] || (/^oplusa_/.test(id) ? PEOPLE.oplusa : PEOPLE.nhanes);
    var band = (test.needAge || test.compare.indexOf("age") >= 0) && (g.age_min > 18 || (g.age_max !== null && g.age_max - g.age_min < 40));
    var who = w[g.sex === "male" ? 0 : 1], last = w[2] || "";
    if (g.bodyweight_class) return shared ? weightClass(g.bodyweight_class).replace(" class", "") + " " + who : who.replace("power", "") + " your size";
    if (band && !shared) return last ? (g.sex === "male" ? "male" : "female") + " racers your age" : who.replace("power", "") + " your age";      // the line above the card has the full name
    return who + (band ? " " + ages(g) : "") + last;
  }
  // The line under the chart: "Better than 65% of male powerlifters". `alone` leaves the people out, for the What If.
  function phrase(test, r, ref, shared, alone) {
    var n = whole(r.percentile), of = alone ? "%" : "% of " + people(test, ref, shared);
    if (r.worseShare === 0 && r.tiedShare > 0) return "Tied with " + Math.max(1, Math.round(100 * r.tiedShare)) + of;
    if (test.smaller && r.percentile < 50) return test.smaller + " than " + whole(100 * r.betterShare) + of;      // neither end is better: say the side with more people
    if (r.percentile < 0.5) return (test.than === "Faster" ? "Slowest" : test.than === "Taller" ? "Shortest" : "Lowest") + " 1" + of;
    return (test.than || "Better") + " than " + n + of;
  }
  function caption(test, r, ref, shared) { return phrase(test, r, ref, shared).toUpperCase(); }
  // "That's better than 90%." -> [before, "90%"]
  function whatIf(test, ref, now, then) {
    var p = phrase(test, then, ref, false, true), k = p.search(/[\d.]+%$/), same = p === phrase(test, now, ref, false, true);
    var words = p.slice(0, k).replace(/^./, function (c) { return c.toLowerCase(); });
    return [/^tied/.test(words) ? "You\u2019d " + (same ? "still " : "") + "be tied with " : "That\u2019s " + (same ? "still " : "") + (/est $/.test(words) && !/than/.test(words) ? "the " : "") + words, p.slice(k)];
  }

  // ---------- who the group is, in one line, and where the numbers come from ----------
  function ages(g) { return g.age_max === null ? g.age_min + "+" : g.age_min + "\u2013" + g.age_max; }
  function weightClass(c) { return c.charAt(0) === ">" ? c.slice(1).replace(" kg", "+ kg class") : c.replace("<=", "") + " class"; }
  var GROUPS = {   // cohort -> [men, women, last part]
    oplusa_bench_press: ["Male powerlifters", "Female powerlifters", "U.S. meets"],
    fv_ohp: ["Men", "Women", "gym lifts logged online"],
    firefighter_pushups: ["Male firefighters", "", "Indiana"], college_pushups: ["", "College women", "one U.S. campus"],
    cnssch19_pullups: ["Male students", "", "China"], lerecruit_pullups: ["", "Female police recruits", "California"],
    strand_plank: ["College men", "College women", "U.S."],
    nhanes: ["U.S. men", "U.S. women", ""],
    chms5_vo2: ["Canadian men", "Canadian women", "step test"], nhanes9904_vo2: ["U.S. men", "U.S. women", "treadmill"], friend15_vo2: ["U.S. men", "U.S. women", "lab tested"],
    oru_mile: ["College men", "College women", "one U.S. campus"],
    cb17_5k: ["Men", "Women", "Cherry Blossom 5K"], mcmtt_10k: ["Men", "Women", "Turkey Trot 10K"], nyc19_marathon: ["Men", "Women", "New York City"]
  };
  GROUPS.oplusa_squat = GROUPS.oplusa_deadlift = GROUPS.oplusa_bench_press;
  function groupLine(ref) {
    var g = ref.d.group, w = GROUPS[ref.d.cohort_id] || GROUPS.nhanes, parts = [w[g.sex === "male" ? 0 : 1]];
    if (g.age_min !== null) parts.push(ages(g));
    if (g.bodyweight_class) parts.push(weightClass(g.bodyweight_class));
    if (ref.d.cohort_id === "fv_ohp" && g.bodyweight_class) parts.push("logged online");      // or it reads as men in general
    else if (g.mode === "ran_or_walked") parts.push("ran or walked");
    else if (w[2] && !g.bodyweight_class) parts.push(w[2]);
    return parts.join(" \u00b7 ");
  }
  var SOURCES = {
    oplusa_bench_press: "OpenPowerlifting", oplusa_squat: "OpenPowerlifting", oplusa_deadlift: "OpenPowerlifting", fv_ohp: "FitnessVolt", firefighter_pushups: "Yang et al.",
    college_pushups: "Adams et al.", cnssch19_pullups: "CNSSCH", lerecruit_pullups: "Lockie et al.", strand_plank: "Strand et al.", chms5_vo2: "Statistics Canada", friend15_vo2: "FRIEND registry",
    oru_mile: "ORU Field Test", cb17_5k: "Cherry Blossom 5K", mcmtt_10k: "MCM Turkey Trot", nyc19_marathon: "NYC Marathon"
  };
  function years(ref) {   // "2022-01 to 2026-12" -> "2022–26"
    var y = String(ref.d.years).match(/\d{4}/g);
    if (!y) return "undated";
    var a = y[0], b = y[y.length - 1];
    return a === b ? a : a + "\u2013" + (a.slice(0, 2) === b.slice(0, 2) ? b.slice(2) : b);
  }
  // What to know about each group before reading much into a rank, for "Data & method". The facts are the research
  // package's; the words are for visitors.
  var LIFTERS = "These are competitors with judged, paused or full-depth lifts, not gym members or the public.";
  var DXA = "Measured by DXA scan, which this survey only did up to age 59. Calipers, scales and photos can read several points off.";
  var OLDER = "Measured by DXA scan. It\u2019s the only national scan data for people over 59, and it\u2019s about twenty years old.";
  var EXAM = "Everyone was measured in person. About one in four people invited took part, so the group may differ a little from the whole country.";
  var ABOUT = {
    oplusa_bench_press: LIFTERS, oplusa_squat: LIFTERS, oplusa_deadlift: LIFTERS,
    fv_ohp: "Lifters logged these numbers themselves online. Nobody checked the form, or whether a max was lifted or estimated, so read the rank loosely.",
    firefighter_pushups: "Counts were published in five bands, paced by a metronome and stopped at 80. The ranks in between come from a curve fitted to those bands.",
    college_pushups: "A small group: 72 volunteers at one college, doing push-ups on their toes.",
    cnssch19_pullups: "A national student survey that counted real zeros. Only the 25th, 50th and 75th percentiles were published, so the rest comes from a fitted curve.",
    strand_plank: "A small study that published every tenth percentile from the 10th to the 90th. Long holds past that are estimates.",
    nhanes1114_grip_combined: "A national survey with a grip tester. This is the best squeeze of each hand, added together.",
    nhanes1114_grip_best: "A national survey with a grip tester. This is the single best squeeze of either hand.",
    chms5_vo2: "A national survey, but VO\u2082 max was estimated from a step test. Lab and watch numbers are different measurements.",
    nhanes9904_vo2: "Estimated from heart rate on a treadmill. People with heart, lung or joint limits weren\u2019t tested, so this group was healthier than the public.",
    friend15_vo2: "Measured in a lab with a breathing mask. A 2022 update of this registry runs 1.5 to 4.6 lower, so this version is a little tougher.",
    nhanes2123_pulse: "Taken seated with an automatic cuff. Includes people on heart-rate drugs. " + EXAM,
    oru_mile: "Timed by instructors at one university, with varsity athletes left out. A few runners were 17.",
    cb17_5k: "One event, walkers included, so it\u2019s slower than a race made up only of runners.",
    mcmtt_10k: "One yearly holiday race, everyone who finished.",
    nyc19_marathon: "Everyone who finished one race on a hilly course. People who dropped out aren\u2019t counted.",
    nhanes1114_ffmi: DXA, nhanes1114_ffm: DXA, nhanes1114_lst: DXA,
    nhanes9906_ffmi: OLDER, nhanes9906_ffm: OLDER,
    nhanes2123_height: EXAM, nhanes2123_arm: "The arm hangs relaxed, not flexed. " + EXAM, nhanes2123_waist: "Pregnant women were left out. " + EXAM
  };
  function about(ref) { return ABOUT[ref.d.cohort_id] || ""; }
  function sourceLine(ref) { return (SOURCES[ref.d.cohort_id] || "NHANES") + " \u00b7 " + years(ref); }

  return {
    TESTS: TESTS, BY_ID: BY_ID, CATEGORIES: CATEGORIES, HELD: HELD, COHORTS: COHORTS, Problem: Problem,
    pickGroup: pickGroup, allLabel: allLabel, unitOf: unitOf, stepOf: stepOf, unitLabel: unitLabel, oneRepMax: oneRepMax,
    clock: clock, readClock: readClock, feet: feet, readFeet: readFeet, show: show, full: full, suffix: suffix, read: read,
    limits: limits, rangeText: rangeText, check: check, rank: rank, bump: bump, axis: axis, firstWhatIf: firstWhatIf,
    ordinal: ordinal, whole: whole, percentileText: percentileText, people: people, phrase: phrase, caption: caption, whatIf: whatIf,
    groupLine: groupLine, sourceLine: sourceLine, years: years, about: about, round: round
  };
});
