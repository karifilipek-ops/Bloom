// "Where Do You Rank?": the 13 tests, group choice, formats, limits and wording (assets/js/rank-tests.js).
// The scoring itself is checked against a second version of the world model in rank-engine.test.js. Run: node tests/rank-tests.test.js
global.BodymathRank = require("../assets/js/rank-engine.js");
const T = require("../assets/js/rank-tests.js"), E = global.BodymathRank, fs = require("fs"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(a === b, m + ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b));
const problem = (f, m) => { try { f(); ok(false, m + ": no problem raised"); } catch (e) { ok(e instanceof T.Problem, m + ": " + e); return e; } return {}; };
const ROOT = path.join(__dirname, ".."), refs = {}, docs = {};
T.TESTS.forEach((t) => { docs[t.id] = JSON.parse(fs.readFileSync(path.join(ROOT, "where-do-you-rank/data", t.id + ".json"))); refs[t.id] = E.load(docs[t.id]); });
const B = T.BY_ID, model = require("../tools/rank/world-model.mjs");

// The 13 tests, in the approved order. Overhead press, plank, grip, 10K and marathon were taken out to leave fewer choices (Tony, Dec 2026).
eq(T.TESTS.map((t) => t.name).join("|"), "Bench Press|Squat|Deadlift|Push-Ups|Pull-Ups|VO2 Max|Resting Heart Rate|Mile Time|5K Time|Height|Muscle Mass|Arm Circumference|Waist Circumference", "tests");
eq(T.CATEGORIES.map((c) => c[1] + T.TESTS.filter((t) => t.cat === c[0]).length).join(" "), "Strength5 Cardio4 Physique4", "categories");
T.TESTS.forEach((t) => ok(fs.existsSync(path.join(ROOT, t.icon)), "icon for " + t.id));

// Every group a visitor can reach: ranks, a drawable axis, a What If inside the limits, and words for all of it.
let groups = 0;
for (const t of T.TESTS) for (const sex of ["m", "f"]) for (const variant of t.variant ? t.variant.options.map((o) => o[0]) : [""]) {
  {
    const r = T.pickGroup(t, refs[t.id], { sex, variant });
    groups++;
    const g = r.d.group, who = `${t.id} ${sex} ${variant}`;
    ok(r.d.default && g.sex === (sex === "m" ? "male" : "female") && g.age_min === 18 && g.age_max === null, who + " is every adult of that sex");
    ok(T.about(t).length > 40, who + " words");
    for (const sys of ["imperial", "metric"]) {
      const u = T.unitOf(t, sys), lim = T.limits(r, u), median = E.convert(r.rankToScore(50), r.unit, u);
      for (const s of [lim[0], median, lim[1]]) {
        const k = T.rank(r, s, u), ax = T.axis(t, r, u, [s]);
        ok(k.percentile >= 0 && k.percentile <= 100 && !/100th|NaN|undefined/.test(T.caption(t, k, r) + T.caption(t, k, r, true)), who + " rank at " + s);
        ok(ax.lo <= s + 1e-9 && ax.hi >= s - 1e-9 && ax.ticks.length >= 2 && ax.ticks.length <= 8, who + " axis at " + s + " " + JSON.stringify(ax));
        // the same score by age, and never by body weight
        const st = T.stack(t, refs[t.id], { sex, variant }, r, s, u); eq(st.rows.length, 6, who + " rows");
        for (const [i, row] of st.rows.entries()) ok(row.share >= 0 && row.share <= 100 && /^([1-9]\d?|99\.\d)%$/.test(row.text) && /^\d\d(\u2013\d\d|\+)$/.test(row.label) && !/NaN|undefined|null/.test(st.head) && (!i || row.label !== st.rows[i - 1].label), who + " row " + JSON.stringify(row));
        for (const d of [1, -1]) { const b = T.bump(t, r, s, u, d); ok(b >= lim[0] - 1e-6 && b <= lim[1] + 1e-6, who + " bump " + b); }
      }
    }
  }
}
eq(groups, 26, "13 tests for two sexes");
// Bench Press from the approved result page.
const men = T.pickGroup(B.bench_press, refs.bench_press, { sex: "m" });
const beats = (id, sex, v) => T.rank(T.pickGroup(B[id], refs[id], { sex }), v, T.unitOf(B[id], "imperial")).percentile;
// Tony, Dec 2026: "their actual rank amongst everyone on Earth". A 315 squat said 9% when the crowd was powerlifters.
ok(beats("squat", "m", 315) > 98 && beats("deadlift", "m", 315) > 95 && beats("bench_press", "m", 225) > 97, "strong lifts beat nearly everyone");
eq(T.SOURCE_LINE, "Worldwide estimate", "source line");
// Among lifters and runners: the first tab.
{ const P = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/rank/world-params.json"))), world = (t, sex) => T.groups(t, refs[t.id], { sex }).all, crowd = (t, sex) => T.groups(t, refs[t.id], { sex, among: t.crowd }).all;
  const share = (t, sex) => { const p = P.tests[t.id], s = p[sex], c = p.crowd && p.crowd[sex].share || s.trained.share.map((x, i) => x + s.advanced.share[i]); let a = 0, n = 0; P.population[sex].forEach((x, i) => { n += x; a += x * c[p.ages.findLastIndex((g) => g <= 18 + i)]; }); return { of: a / n, people: a * 1e6 }; };
  eq(T.TESTS.filter((t) => t.crowd).map((t) => t.id + ":" + t.crowd).join(" "), "bench_press:lifters squat:lifters deadlift:lifters push_ups:lifters pull_ups:lifters one_mile:runners run_5k:runners ffmi:lifters", "tests with a second group");
  for (const t of T.TESTS.filter((t) => t.crowd)) for (const sex of ["m", "f"]) {
    const w = world(t, sex), c = crowd(t, sex), full = sex === "m" ? "male" : "female", n = share(t, full), who = t.id + " " + full, g = T.groups(t, refs[t.id], { sex, among: t.crowd });
    eq(g.age.length, 6, who + " crowd groups");
    // They are some of the people in the world, so no more of them can reach a mark than people can.
    for (let p = 1; p < 99.95; p += 0.5) { const x = c.rankToScore(p), a = c.scoreToRank(x).topShare * n.of, b = w.scoreToRank(x).topShare; ok(a <= b * 1.1, who + " at " + x.toFixed(1) + ": " + a + " of the world, but " + b + " of people"); }
    // The same, age by age, and it is never easier to be ahead of them than of everyone.
    const W = T.groups(t, refs[t.id], { sex }).age, C = T.groups(t, refs[t.id], { sex, among: t.crowd }).age;
    [[c, w, n.of, "all"], ...C.map((a, i) => [a, W[i], 0, a.d.group.age_min])].forEach(([a, b, of, age]) => {
      const lo = a.d.group.age_min, hi = a.d.group.age_max || 200, p = P.tests[t.id], sh = p.crowd ? p.crowd[full].share : p[full].trained.share.map((x, i) => x + p[full].advanced.share[i]);
      let some = 0, every = 0; P.population[full].forEach((x, i) => { const y = 18 + i; if (y >= lo && y <= hi) { every += x; some += x * sh[p.ages.findLastIndex((g) => g <= y)]; } });
      let worst = 0, easy = ""; for (let q = 1; q < 99.95; q += 0.5) { const x = a.rankToScore(q), A = a.scoreToRank(x), B = b.scoreToRank(x); const them = A.topShare * some / every; if (them > 1e-5) worst = Math.max(worst, them / B.topShare);      // past one in 100,000 nothing on the page shows it
         if (T.whole(A.percentile) > T.whole(B.percentile)) easy = q + ": " + A.percentile + " over " + B.percentile; }
      ok(worst <= 1.3, who + " age " + age + ": more of them than people, " + worst.toFixed(2)); eq(easy, "", who + " age " + age + " easier than everyone");
    });
    const x = c.rankToScore(50), r = T.rank(c, x, c.unit); ok(r.percentile < T.rank(w, x, w.unit).percentile, who + " is a harder crowd");
    ok(T.phrase(t, r).endsWith("% of " + T.whom(c)) && T.stack(t, refs[t.id], { sex, among: t.crowd }, c, x, c.unit).head.endsWith(" this % of " + T.whom(c)), who + " words");
    const says = T.crowdWho(t, sex), one = says.match(/about 1 in (\d+)/), pct = says.match(/about (\d+)%/), m = says.match(/about ([\d,]+) worldwide/);
    ok(one ? Math.abs(1 / n.of - one[1]) < 1 : pct ? Math.abs(100 * n.of - pct[1]) < 0.6 : Math.abs(n.people / +m[1].replace(",", "") - 1) < 0.08, who + " says " + says + " and is " + n.of + ", " + n.people);
    ok(T.crowdHow(t).length > 40, who + " method");
  }
  // Tony, Dec 2026: "people who squat 315 and people who squat 405 look exactly the same and thats just not the case".
  const lifter = (id, sex, lb) => T.rank(crowd(B[id], sex), lb, "lb").percentile;
  ok(lifter("squat", "m", 315) > 83 && lifter("squat", "m", 315) < 92 && lifter("squat", "m", 405) > 96, "315 and 405 are far apart among lifters");
  // His strength levels (the 1-Rep Max page), for lifters under 35 at its reference body weights. "an intermediate lifter there beats roughly 8 in 10"
  const RATIOS = eval("(" + fs.readFileSync(path.join(ROOT, "1-rep-max-calculator/index.html"), "utf8").match(/var RATIOS = (\{[\s\S]*?\n {6}\});/)[1] + ")");
  for (const [sex, kg] of [["m", 80], ["f", 60]]) for (const [id, key] of [["squat", "squat"], ["bench_press", "bench"], ["deadlift", "deadlift"]]) {
    const g = model.group(P, id, sex === "m" ? "male" : "female", { lo: 18, hi: 200, kg, among: "lifters" });
    const beat = RATIOS[sex][key].map((r) => 100 * E.ndtr(g.z(r * kg)));
    ok(beat[2] >= 68 && beat[2] <= 88, id + " " + sex + " intermediate beats " + beat[2]); ok(beat[1] < 55 && beat[3] > 85 && beat[4] > 96, id + " " + sex + " levels " + beat.map(Math.round));
  }
}
// The shares "Data & method" gives in words, against the model.
{ const P = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/rank/world-params.json"))), pop = P.population, t = P.tests.bench_press;
  const lifters = (sex) => { let a = 0, n = 0; pop[sex].forEach((x, i) => { const k = t.ages.findLastIndex((g) => g <= 18 + i); n += x; a += x * (t[sex].trained.share[k] + t[sex].advanced.share[k]); }); return 100 * a / n; };
  const near = (x, want, off, m) => ok(Math.abs(x - want) <= off, m + ": " + x.toFixed(1) + ", says " + want), none = (id, sex) => 100 * refs[id][id + "." + sex + ".18plus"].dist.cdf(0), done = (id, sex, s) => 100 * refs[id][id + "." + sex + ".18plus"].shares(s).smaller;
  const say = (id, re) => T.about(B[id]).match(re).slice(1).map(Number), [lm, lw] = say("squat", /about (\d+)% of men and (\d+)% of women/);
  near(lifters("male"), lm, 0.6, "men who lift"); near(lifters("female"), lw, 0.6, "women who lift");
  near(none("push_ups", "male"), 30, 3, "men, no push-up"); near(none("push_ups", "female"), 80, 3, "women, no push-up"); near(none("pull_ups", "male"), 70, 3, "men, no pull-up"); near(none("pull_ups", "female"), 98, 1, "women, no pull-up");
  for (const [id, cut] of [["one_mile", 1500], ["run_5k", 5400]]) { const [a, b] = say(id, /estimate 1 in (\d+) men and 1 in (\d+) women/); near(100 / (100 - done(id, "male", cut)), a, 0.7, id + " men, 1 in"); near(100 / (100 - done(id, "female", cut)), b, 0.7, id + " women, 1 in"); }
  ok(Math.abs(pop.male.concat(pop.female).reduce((a, x) => a + x, 0) / 2 - 2930) < 30, "about 2.9 billion of each"); }

// Runs: at every time, a walker's or a winner's, an older band is never harder to beat than the one before it, and neighbours don't jump.
for (const id of ["one_mile", "run_5k"]) for (const sex of ["m", "f"]) { const t = B[id], g = T.limits(T.pickGroup(t, refs[id], { sex }), "s"); let flip = 0;
  for (let i = 0; i <= 60; i++) { const l = T.stack(t, refs[id], { sex }, T.pickGroup(t, refs[id], { sex }), Math.round(g[0] * Math.pow(g[1] / g[0], i / 60)), "s").rows; l.forEach((x, k) => { if (k) flip = Math.max(flip, l[k - 1].share - x.share); }); }
  ok(flip < 1, id + " " + sex + " age order, worst flip " + flip.toFixed(2)); }
{ const l = T.stack(B.pull_ups, refs.pull_ups, { sex: "f" }, T.pickGroup(B.pull_ups, refs.pull_ups, { sex: "f" }), 0, "reps"); ok(l.head === "Tied with this % of women worldwide" && l.rows.every((x) => parseInt(x.text) > 80), "zero reps: the rows say who tied"); }
// The rows under a result: every band once, youngest first.
const stack = (id, a, v, u) => T.stack(B[id], refs[id], a, T.pickGroup(B[id], refs[id], a), v, u), labels = (l) => l.rows.map((x) => x.label).join("|");
const bs = stack("bench_press", { sex: "m" }, 253, "lb");
eq(labels(bs), "18\u201329|30\u201339|40\u201349|50\u201359|60\u201369|70+", "ages");
eq(bs.head, "Better than this % of men worldwide", "what the numbers mean");
// Each row is that group's own rank, and all rows count the same way round as the headline.
const band = refs.bench_press["bench_press.male.40-49"];
eq(bs.rows[2].text, T.whole(T.rank(band, 253, "lb").percentile) + "%", "40-49 is its own group's rank");
const lo = stack("resting_heart_rate", { sex: "m" }, 62, "bpm"), up = stack("resting_heart_rate", { sex: "m" }, 95, "bpm");
ok(/^Lower than/.test(lo.head) && /^Higher than/.test(up.head) && lo.rows.every((x) => x.share > 50) && up.rows.every((x) => x.share > 50), "a low pulse counts who is higher, a high one who is lower");
eq(stack("vo2_max", { sex: "m" }, 45, "ml/kg/min").head, "Better than this % of men worldwide", "the same words on every test");

// One-rep max: the 1-Rep Max calculator's own formula (Brzycki).
const calc = fs.readFileSync(path.join(ROOT, "1-rep-max-calculator/index.html"), "utf8") + fs.readFileSync(path.join(ROOT, "assets/js/calc.js"), "utf8");
const share = calc.match(/function share\(r\) (\{[^}]*\})/), brz = share && new Function("r", share[1]);
ok(brz && /w \/ share\(r\)/.test(calc) && [1, 5, 10, 12].every((r) => Math.abs(225 / brz(r) - T.oneRepMax(225, r)) < 1e-9), "the 1RM page still uses Brzycki");
eq(T.oneRepMax(225, 1), 225, "1 rep is the max"); eq(T.round(T.oneRepMax(225, 5), 1), 253.1, "225 x 5"); eq(T.round(T.oneRepMax(225, 12), 1), 324, "225 x 12");

// Times and heights as people write them.
[["24:30", 1470], ["1:02:03", 3723], ["2430", 1470], ["45", 45], ["4:05:00", 14700], ["40500", 14700], ["24.30", 1470], [" 7:05 ", 425], ["abc", NaN], ["", NaN], ["7:75", NaN], ["-5:00", NaN]].forEach(([t, s]) => ok(Object.is(T.readClock(t), s), "clock " + t + " -> " + T.readClock(t)));
[["6'1", 73], ["6'1\"", 73], ["6 1", 73], ["5\u20199\u201d", 69], ["73", 73], ["5'11.5", 71.5], ["6'", 72], ["6", 72], ["5'13", NaN], ["tall", NaN]].forEach(([t, s]) => ok(Object.is(T.readFeet(t), s), "feet " + t + " -> " + T.readFeet(t)));
eq(T.clock(14700), "4:05:00", "clock out"); eq(T.clock(65), "1:05", "clock out"); eq(T.feet(71.96), "6'0\"", "feet carries");
eq(T.show(B.height, 73, "in"), "6'1\"", "height"); eq(T.full(B.push_ups, 1, "reps"), "1 rep", "one rep"); eq(T.full(B.bench_press, 315, "lb"), "315 lb", "lb");

// Limits: zero reps are a real score, halves and nonsense are not.
const push = T.pickGroup(B.push_ups, refs.push_ups, { sex: "m" });
eq(T.check(B.push_ups, push, 0, "reps"), 0, "zero reps");
ok(/TIED|LOWEST|BETTER/.test(T.caption(B.push_ups, T.rank(push, 0, "reps"), push)), "zero reps has a caption");
[[1.5, /whole/], [-1, /from 0/], [NaN, /Zero is fine/], [1e6, /from 0/]].forEach(([v, re]) => ok(re.test(problem(() => T.check(B.push_ups, push, v, "reps"), "reps " + v).message), "reps message " + v));
[0, -5, 5000, NaN, Infinity].forEach((v) => problem(() => T.check(B.bench_press, men, v, "lb"), "bench " + v));
eq(T.bump(B.bench_press, men, 279, "lb", 1), 280, "279 up"); eq(T.bump(B.bench_press, men, 279, "lb", -1), 275, "279 down"); eq(T.bump(B.push_ups, push, 0, "reps", -1), 0, "0 stays");

// Units: the same bar gives the same rank in pounds and kilograms.
ok(Math.abs(T.rank(men, 315, "lb").percentile - T.rank(men, 315 * 0.45359237, "kg").percentile) < 1e-6, "lb = kg");

// Words.
eq(T.whole(100), 99.9, "never 100th"); eq(T.whole(99.6), 99.6, "99.6 stays 99.6"); eq(T.whole(0.2), 1, "low end");
const five = T.pickGroup(B.run_5k, refs.run_5k, { sex: "m" });
ok(T.rank(five, 1200, "s").percentile > T.rank(five, 1500, "s").percentile && /^FASTER THAN/.test(T.caption(B.run_5k, T.rank(five, 1500, "s"))), "faster is better");
ok(T.axis(B.run_5k, five, "s", [1500]).reversed, "faster is to the right");
for (const r of Object.values(refs.resting_heart_rate)) ok(T.axis(B.resting_heart_rate, r, "bpm", [48]).reversed, r.id + ": a lower pulse is to the right, like a faster run (Dec 2026)");
// Tony, Dec 2026: the What If only went to 215 lb on a 185 bench. It has to reach the human record on every test, for men and women,
// in both units, whoever they are ranked against (then: "if the upper limit crushes the graph... adjust the graph").
{ const far = (id, sex, units, among, variant) => { const t = B[id], r = T.pickGroup(t, refs[id], { sex, among: among || "", variant }), u = T.unitOf(t, units); return { t, r, u, ax: T.axis(t, r, u, []) }; };
  const BEST = { bench_press: [782.6, 457.5], squat: [1157.4, 728.6], deadlift: [1126.6, 716.5], push_ups: [240, 190], pull_ups: [90, 55], vo2_max: [97.5, 82], resting_heart_rate: [27, 30], one_mile: [222.66, 246.42], run_5k: [755.36, 834], height: [107, 97], ffmi: [41.5, 31], arm_circumference: [24.9, 20.25], waist_circumference: [74, 79] };
  const KG = { lb: 0.45359237, "in": 2.54 };
  eq(Object.keys(BEST).length, T.TESTS.length, "a record for every test");
  for (const id in BEST) BEST[id].forEach((best, i) => { for (const units of ["imperial", "metric"]) for (const among of B[id].crowd ? ["", B[id].crowd] : [""]) {
    const { r, t, u, ax } = far(id, i ? "f" : "m", units, among), who = id + (i ? " women " : " men ") + u + " " + (among || "everyone"), x = best * (units === "metric" && KG[T.unitOf(t, "imperial")] || 1), lim = T.limits(r, u), slow = r.direction === "lower_better" || id === "resting_heart_rate";
    ok(x >= ax.lo - 0.5 && x <= ax.hi + 0.5, who + ": the record is on the slider: " + x + " in " + ax.lo + " to " + ax.hi); ok(slow ? ax.lo > x * 0.8 : ax.hi < x * 1.3, who + ": and it is where the slider ends, more or less");
    for (const v of T.reach(r, u)) if (isFinite(v)) ok(v >= lim[0] - 1e-6 && v <= lim[1] + 1e-6, who + " may be entered: " + v);
    // The hill keeps most of the chart however far away the record is, and the scale never doubles back or tears.
    const [a, b] = [-1, 1].map((s) => ax.at(E.convert(r.bell().edge(0.02, s), r.unit, u))); ok(b - a > 0.62, who + " hill fills the chart: " + (b - a).toFixed(2));
    let was = -1; for (let k = 0; k <= 200; k++) { const v = ax.lo + (ax.hi - ax.lo) * k / 200, f = ax.at(v); ok(f > was && f >= 0 && f <= 1 + 1e-9, who + " runs one way"); ok(Math.abs(ax.value(f) - v) < 1e-6 * (ax.hi - ax.lo), who + " there and back: " + v); was = f; }
    let slope = 0; for (let k = 0; k < 300; k++) { const d = ax.value((k + 1) / 300) - ax.value(k / 300); ok(!k || (d / slope < 1.25 && d / slope > 0.8), who + " tightens gradually, no kink: " + d / slope); slope = d; }
    ax.ticks.forEach((k, n) => { const p = ax.ticks[n - 1]; ok(!n || (ax.at(k.value) - ax.at(p.value)) * 236 > (k.label.length + p.label.length) * 7.05 / 2 + 4, who + " numbers don't touch on a small phone: " + ax.ticks.map((q) => q.label).join(" ")); });
    for (const odd of lim) { const far = T.axis(t, r, u, [odd]); far.ticks.forEach((k, n) => { const p = far.ticks[n - 1]; ok(!n || (far.at(k.value) - far.at(p.value)) * 236 > (k.label.length + p.label.length) * 7.05 / 2 + 4, who + " at " + odd + " numbers don't touch: " + far.ticks.map((q) => q.label).join(" ")); }); ok(new Set(far.ticks.map((k) => /h$/.test(k.label))).size === 1, who + " one way of writing times: " + far.ticks.map((q) => q.label).join(" ")); }
  } });
  const { r, t, u } = far("bench_press", "m", "imperial", "lifters");
  for (const id of ["one_mile", "run_5k"]) for (const sex of ["m", "f"]) { const g = T.groups(B[id], refs[id], { sex }); for (let p = 90; p < 99.99; p += 0.05) { const v = g.all.rankToScore(p), a = g.age.slice(1).map((r) => r.scoreToRank(v).percentile); ok(a.every((x, i) => !i || x >= a[i - 1] - 0.02), id + " " + sex + ": a time doesn't rank lower among older people: " + v + " " + a); } } ok(T.axis(t, r, u, [900]).hi === 900, "a bigger typed score still fits"); }

// The line under the chart names the sex it ranks against, never "people" (Tony, Dec 2026).
const cap = (id, a, v, u) => { const r = T.pickGroup(B[id], refs[id], a); return T.caption(B[id], T.rank(r, v, u)); };
eq(cap("bench_press", { sex: "m" }, 135, "lb").replace(/\d+%/, "N%"), "BETTER THAN N% OF MEN WORLDWIDE", "bench"); eq(cap("bench_press", { sex: "m" }, 900, "lb"), "BETTER THAN 99.9% OF MEN WORLDWIDE", "never 100%");
for (const [id, among, m, f] of [["squat", "lifters", "men who lift", "women who lift"], ["one_mile", "runners", "men who run", "women who run"], ["height", "", "men worldwide", "women worldwide"]]) for (const sex of ["m", "f"]) eq(T.whom(T.pickGroup(B[id], refs[id], { sex, among })), sex === "m" ? m : f, "whom: " + id);
eq(cap("run_5k", { sex: "f" }, 1560, "s").replace(/[\d.]+%/, "N%"), "FASTER THAN N% OF WOMEN WORLDWIDE", "5K");
eq(cap("vo2_max", { sex: "m" }, 45, "ml/kg/min").replace(/\d+%/, "N%"), "BETTER THAN N% OF MEN WORLDWIDE", "VO2");
eq(cap("ffmi", { sex: "m" }, 21.5, "kg/m2").replace(/\d+%/, "N%"), "MORE MUSCULAR THAN N% OF MEN WORLDWIDE", "FFMI");
ok(/^LOWER THAN 9\d% OF WOMEN WORLDWIDE$/.test(cap("resting_heart_rate", { sex: "f" }, 62, "bpm")) && /^HIGHER THAN 9\d% OF WOMEN WORLDWIDE$/.test(cap("resting_heart_rate", { sex: "f" }, 95, "bpm")), "a pulse is lower or higher, never better: " + cap("resting_heart_rate", { sex: "f" }, 62, "bpm"));
ok(/^SMALLER THAN/.test(cap("waist_circumference", { sex: "m" }, 32, "in")) && /^LARGER THAN/.test(cap("waist_circumference", { sex: "m" }, 48, "in")), "waist says the side with more people");
eq(cap("pull_ups", { sex: "m" }, 0, "reps").replace(/\d+%/, "N%"), "TIED WITH N% OF MEN WORLDWIDE", "tied at zero");
eq(cap("bench_press", { sex: "m", among: "lifters" }, 10, "lb"), "BETTER THAN 1% OF MEN WHO LIFT", "the bottom is said like the rest"); eq(cap("run_5k", { sex: "f", among: "runners" }, 3600, "s"), "FASTER THAN 1% OF WOMEN WHO RUN", "a slow one too");
{ const say = (lb) => cap("bench_press", { sex: "m", among: "lifters" }, lb, "lb").match(/[\d.]+/)[0]; eq([315, 335, 365, 385, 405, 455].map(say).join(), "98,99,99.6,99.8,99.9,99.9", "past 99, heavier lifts are told apart"); }
// The What If: the very words the line under the chart uses (Tony, Dec 2026), on every test, sex and tab.
const wi = (id, sex, now, then, u, o) => { const r = T.pickGroup(B[id], refs[id], { sex, ...o }); return T.thenSaid(B[id], r, now, then, u).replace(/[\d.]+%/, "N%"); };
eq([wi("bench_press", "m", 315, 365, "lb"), wi("bench_press", "m", 185, 65, "lb", { among: "lifters" }), wi("run_5k", "m", 1560, 1400, "s", { among: "runners" }), wi("run_5k", "m", 1400, 1445, "s"), wi("pull_ups", "m", 5, 6, "reps")].join("|"), "Better than N% of men worldwide|Better than N% of men who lift|Faster than N% of men who run|Faster than N% of men worldwide|Better than N% of men worldwide", "what if");
eq([wi("resting_heart_rate", "m", 68, 90, "bpm"), wi("resting_heart_rate", "m", 60, 50, "bpm"), wi("height", "m", 72, 74, "in"), wi("waist_circumference", "f", 30, 28, "in")].join("|"), "Higher than N% of men worldwide|Lower than N% of men worldwide|Taller than N% of men worldwide|Smaller than N% of women worldwide", "and where neither way is better");
eq(wi("bench_press", "m", 315, 315, "lb"), "same as your result", "it starts on YOU");
for (const t of T.TESTS) for (const r of Object.values(refs[t.id])) { const u = T.unitOf(t, "imperial"), qs = [0.1, 0.6, 2, 15, 45, 55, 85, 98, 99.4, 99.9].map((q) => E.convert(r.rankToScore(q), r.unit, u));
  for (const a of qs) for (const b of qs) { if (Math.abs(a - b) < 0.05) continue; const c = T.thenLine(t, r, a, b, u); ok(c.toUpperCase() === T.caption(t, T.rank(r, b, u)), r.id + " says what the caption would: " + JSON.stringify(c)); ok(!/(^| )0%|100%|percentile|Top |\d(st|nd|rd|th)\b|NaN|undefined/.test(c), r.id + " " + JSON.stringify(c)); } }
// Nobody gets a card for more than the human record.
eq([["bench_press", "m", "lb", {}], ["bench_press", "f", "kg", {}], ["push_ups", "m", "reps", {}], ["one_mile", "m", "s", {}], ["height", "f", "in", {}]].map(([id, sex, u, o]) => T.rangeText(B[id], T.pickGroup(B[id], refs[id], { sex, ...o }), u)).join("|"), "10 to 785 lb|5 to 210 kg|0 to 240 reps|3:42 to 2:00:00|3'4\" to 8'1\"", "limits");
// A message names the very ends the form takes, for every test, unit and sex (it said 97 for a VO2 max that goes to 97.5).
for (const t of T.TESTS) for (const system of ["imperial", "metric"]) for (const sex of ["m", "f"]) { const u = T.unitOf(t, system), r = T.pickGroup(t, refs[t.id], { sex, among: "" }), g = T.limits(r, u), said = T.rangeText(t, r, u).split(" to "), top = T.read(t, said[1].replace(/ (lb|kg|in|cm|bpm|reps)$/, ""), u), low = T.read(t, said[0], u);
  ok(Math.abs(top - g[1]) < 0.05 && low >= g[0] - 0.05 && low - g[0] < 5, [t.id, u, sex, "says", said.join(" to "), "and takes", g.join(" to ")].join(" ")); T.check(t, r, top, u); T.check(t, r, low, u); }
// A resting pulse nobody has at rest is asked about, never ranked or shared. Real high ones still count.
for (const sex of ["m", "f"]) { const t = B.resting_heart_rate, r = T.pickGroup(t, refs[t.id], { sex }), says = (v) => { try { T.check(t, r, v, "bpm"); return "fine"; } catch (e) { return e.message; } };
  eq([says(120), says(140), says(141), says(200), says(720), says(24)].join("|"), "fine|fine" + "|That\u2019s very high for a resting pulse. Sit still for five minutes and count again. Still over 140? Call a doctor.".repeat(3) + "|Enter a resting pulse from 25 to 140 bpm.", "a pulse too high to be at rest, " + sex); }
// The upper right of the card: what the line under the chart leaves over, in the test's own word.
const top = (id, sex, v, u, o) => { const b = T.best(B[id], T.rank(T.pickGroup(B[id], refs[id], { sex, ...o }), v, u)); return (b.word + " " + b.share).replace(/\d+%/, "N%"); };
eq([top("squat", "m", 283, "lb", { among: "lifters" }), top("bench_press", "f", 460, "lb", { among: "lifters" }), top("run_5k", "m", 1300, "s"), top("run_5k", "m", 3000, "s", { among: "runners" }), top("height", "m", 74, "in"), top("height", "m", 64, "in"), top("resting_heart_rate", "m", 50, "bpm"), top("resting_heart_rate", "m", 95, "bpm"), top("waist_circumference", "m", 30, "in"), top("waist_circumference", "m", 48, "in"), top("ffmi", "m", 24, "kg/m2"), top("pull_ups", "f", 0, "reps")].join("|"), "Top N%|Top 0.N%|Fastest N%|Ahead of N%|Tallest N%|Taller than N%|Lowest N%|Highest N%|Smallest N%|Largest N%|Top N%|Tied with N%", "the upper right corner");
for (const t of T.TESTS) for (const r of Object.values(refs[t.id])) for (const q of [0.05, 0.6, 12, 49.7, 50.2, 81, 99.4, 99.95]) { const u = T.unitOf(t, "imperial"), k = T.rank(r, E.convert(r.rankToScore(q), r.unit, u), u), b = T.best(t, k), n = parseFloat(T.phrase(t, k).match(/[\d.]+(?=%)/)[0]), m = parseFloat(b.share);
  ok(b.word === "Tied with" || n < 50 ? b.share === T.phrase(t, k).match(/<?[\d.]+%/)[0] && /^(Tied with|Ahead of|\w+ than)$/.test(b.word) : Math.abs(m + n - 100) < 1e-9 && m <= 50, r.id + " adds up: " + b.word + " " + b.share + " / " + T.phrase(t, k)); ok(/^(\d{1,2}|0\.\d|99\.\d)%$/.test(b.share), r.id + " " + b.share); }
// The corner rolls down to a "Top" and up to an "Ahead of" (rank.js, startRoll).
ok(T.best(B.squat, T.rank(T.pickGroup(B.squat, refs.squat, { sex: "m" }), 315, "lb")).down === true && !T.best(B.squat, T.rank(T.pickGroup(B.squat, refs.squat, { sex: "m" }), 45, "lb")).down && !T.best(B.pull_ups, T.rank(T.pickGroup(B.pull_ups, refs.pull_ups, { sex: "f" }), 0, "reps")).down, "only the better half counts down");
// The label over the score, and the 1-Rep Max calculator's own formula.
eq([T.cardLabel(B.squat, true), T.cardLabel(B.squat), T.cardLabel(B.push_ups), T.cardLabel(B.ffmi, true), T.cardLabel(B.run_5k)].join("|"), "Squat \u00b7 Est 1RM|Squat \u00b7 1RM|Push-Ups|Muscle Mass \u00b7 Est FFMI|5K Time", "labels"); eq([T.shareLabel(B.squat, true), T.shareLabel(B.height), T.shareLabel(B.ffmi, true)].join("|"), "Squat Est 1RM|Height|Muscle Mass Est FFMI", "on the share cards"); eq([[B.squat, 253, "lb"], [B.run_5k, 1560, "s"], [B.height, 70, "in"], [B.push_ups, 1, "reps"], [B.resting_heart_rate, 62, "bpm"], [B.arm_circumference, 14.5, "in"]].map((x) => T.labelled(...x)).join("|"), "253 lb|26:00|5'10\"|1 rep|62 bpm|14.5 in", "under a test's name"); eq(Math.round(T.oneRepMax(225, 5)), 253, "225 x 5");

eq([["run_5k", "25"], ["one_mile", "7"], ["run_5k", "2430"], ["run_5k", "1:05:00"], ["one_mile", "7:30"]].map(([id, x]) => T.read(B[id], x, "s")).join(), "1500,420,1470,3900,450", "a lone number means what a person means by it");

// The scale runs until the hill is down on both sides, whatever the units.
for (const t of T.TESTS) for (const r of Object.values(refs[t.id]).filter((x) => x.d.default)) for (const sys of ["imperial", "metric"]) {
  const u = T.unitOf(t, sys), ax = T.axis(t, r, u, []), h = (v) => r.bell().height(E.convert(v, u, r.unit));
  ok(h(ax.lo) < 0.0211 && h(ax.hi) < 0.0211 && ax.ticks.length >= 3 && ax.ticks.length <= 8 && ax.ticks.every((k) => k.value >= 0 && k.value >= ax.lo && k.value <= ax.hi), r.id + " " + u + " axis: " + h(ax.lo).toFixed(3) + " " + h(ax.hi).toFixed(3) + " " + ax.ticks.map((k) => k.label).join(" "));
}

// The example on the tool's home is a real result: a 225 lb bench press vs lifters. Its hill and words are written down, so the
// page needn't load the data to draw it; new data fails here with the numbers to put in rank-chart.js and index.html.
{
  const win = {}; new Function("window", "document", fs.readFileSync(path.join(ROOT, "assets/js/rank-chart.js"), "utf8"))(win, {});
  const t = B.bench_press, r = T.pickGroup(t, refs[t.id], { sex: "m", among: t.crowd }), ax = T.axis(t, r, "lb", [225]), bell = r.bell(), ex = win.RankChart.EXAMPLE, k = T.rank(r, 225, "lb");
  const at = (f) => bell.height(E.convert(ax.value(f), "lb", r.unit)), want = { you: +ax.at(225).toFixed(4), mode: +ax.at(E.convert(bell.mode, r.unit, "lb")).toFixed(4), ticks: ax.ticks.map((x) => [+ax.at(x.value).toFixed(4), x.label]), hill: Array.from({ length: 41 }, (_, i) => +at(i / 40).toFixed(4)) };
  let off = 0; for (let i = 0; i <= 420; i++) off = Math.max(off, Math.abs(win.RankChart.smoothly(ex.hill, i / 420) - at(i / 420)));
  ok(off * 112 < 0.5 && Math.abs(ex.you - want.you) < 0.002 && Math.abs(ex.mode - want.mode) < 0.002 && ex.ticks.length === want.ticks.length && ex.ticks.every((x, i) => x[1] === want.ticks[i][1] && Math.abs(x[0] - want.ticks[i][0]) < 0.002), "the example's graph is the real one, " + (off * 112).toFixed(2) + "px off; EXAMPLE should be " + JSON.stringify(want));
  const html = fs.readFileSync(path.join(ROOT, "where-do-you-rank/index.html"), "utf8"), word = (id) => (new RegExp('id="' + id + '">(.*?)</span>').exec(html) || [])[1].replace(/<[^>]+>/g, ""), best = T.best(t, k);
  eq([word("rk-eg-n"), word("rk-eg-u"), word("rk-eg-w"), word("rk-eg-p"), word("rk-eg-c").toUpperCase()].join("|"), ["225", "lb", best.word, best.share, T.caption(t, k).replace(/<[^>]+>/g, "").toUpperCase()].join("|"), "and so are its words");
  ok(html.includes("a 225 lb one-rep max bench press is " + best.word.toLowerCase() + " " + best.share + ", " + T.caption(t, k).toLowerCase().replace(/<[^>]+>/g, "") + "."), "and what a screen reader says");
}

// The public data files carry no working notes.
const raw = JSON.stringify(docs);
["commercial_reuse", "status_reason", "small_group_note", "Do not launch", "recruitment"].forEach((w) => ok(!raw.includes(w), "public data has no " + w));

// Two things in rank.js with one name: the later one silently wins, and the form forgets what was typed (Dec 2026).
const sharedNames = (code) => {
  const names = [...code.matchAll(/^  function (\w+)/gm)].map((m) => m[1]);
  for (const m of code.matchAll(/^  var /gm)) {
    let i = m.index + 6, depth = 0, quote = "", start = i;
    const name = () => { const n = /^\s*(\w+)/.exec(code.slice(start, i)); if (n) names.push(n[1]); };
    for (; i < code.length; i++) { const c = code[i];
      if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; } else if (c === '"' || c === "'") quote = c;
      else if ("([{".includes(c)) depth++; else if (")]}".includes(c)) depth--;
      else if (!depth && (c === "," || c === ";")) { name(); start = i + 1; if (c === ";") break; } } }
  return [names.length, names.filter((n, i) => names.indexOf(n) !== i).join()];
};
const [named, twice] = sharedNames(fs.readFileSync(path.join(ROOT, "assets/js/rank.js"), "utf8")); ok(named > 100, "names read: " + named); eq(twice, "", "every name in rank.js is used once");
eq(sharedNames('  var a = f(1, "x, b"), wide = 2;\n  function wide() {}\n')[1], "wide", "and a clash is caught");

console.log(`rank-tests: ${pass} passed, ${fail} failed (${groups} group choices)`);
process.exit(fail ? 1 : 0);
