// "Where Do You Rank?": the 18 tests, group choice, formats, limits and wording (assets/js/rank-tests.js).
// The scoring itself is checked against the research package in rank-engine.test.js. Run: node tests/rank-tests.test.js
global.BodymathRank = require("../assets/js/rank-engine.js");
const T = require("../assets/js/rank-tests.js"), E = global.BodymathRank, fs = require("fs"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(a === b, m + ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b));
const problem = (f, m) => { try { f(); ok(false, m + ": no problem raised"); } catch (e) { ok(e instanceof T.Problem, m + ": " + e); return e; } return {}; };
const ROOT = path.join(__dirname, ".."), refs = {}, docs = {};
T.TESTS.forEach((t) => { docs[t.id] = JSON.parse(fs.readFileSync(path.join(ROOT, "where-do-you-rank/data", t.id + ".json"))); refs[t.id] = E.load(docs[t.id]); });
const B = T.BY_ID;

// The 18 tests, in the approved order.
eq(T.TESTS.map((t) => t.name).join("|"), "Bench Press|Squat|Deadlift|Overhead Press|Push-Ups|Pull-Ups|Plank|Grip Strength|VO\u2082 Max|Resting Heart Rate|Mile Time|5K Time|10K Time|Marathon Time|Height|Muscle Mass|Arm Circumference|Waist Circumference", "tests");
eq(T.CATEGORIES.map((c) => c[1] + T.TESTS.filter((t) => t.cat === c[0]).length).join(" "), "Strength8 Cardio6 Physique4", "categories");
T.TESTS.forEach((t) => ok(fs.existsSync(path.join(ROOT, t.icon)), "icon for " + t.id));

// Every group a visitor can reach: ranks, a drawable axis, a What If inside the limits, and words for all of it.
let groups = 0;
for (const t of T.TESTS) for (const sex of ["m", "f"]) for (const variant of t.variant ? t.variant.options.map((o) => o[0]) : [""]) {
  const asks = [{ age: 30 }];
  if (t.needAge) for (let age = 18; age <= 95; age++) asks.push({ age });
  for (const a of asks) {
    let r;
    try { r = T.pickGroup(t, refs[t.id], { sex, variant, ...a }); } catch (e) { ok(e instanceof T.Problem && e.message.length > 20, `${t.id} ${sex} ${JSON.stringify(a)}: ${e}`); continue; }
    groups++;
    const g = r.d.group, who = `${t.id} ${sex} ${variant} ${JSON.stringify(a)}`;
    ok(g.sex === (sex === "m" ? "male" : "female"), who + " sex");
    if (t.needAge) ok(a.age >= g.age_min && (g.age_max === null || a.age <= g.age_max), who + " age band");
    ok(T.about(r) && T.groupLine(r) && !/undefined|null/.test(T.groupLine(r) + T.sourceLine(r)), who + " words");
    for (const sys of ["imperial", "metric"]) {
      const u = T.unitOf(t, sys), lim = T.limits(r, u), median = E.convert(r.rankToScore(50), r.unit, u);
      for (const s of [lim[0], median, lim[1]]) {
        const k = T.rank(r, s, u), ax = T.axis(t, r, u, [s]), w = T.firstWhatIf(t, r, ax, s, u);
        ok(k.percentile >= 0 && k.percentile <= 100 && !/100th|NaN|undefined/.test(T.percentileText(k) + T.caption(t, k, r) + T.caption(t, k, r, true)), who + " rank at " + s);
        ok(ax.lo <= s + 1e-9 && ax.hi >= s - 1e-9 && ax.ticks.length >= 2 && ax.ticks.length <= 8, who + " axis at " + s + " " + JSON.stringify(ax));
        ok(w >= lim[0] - 1e-6 && w <= lim[1] + 1e-6 && w !== s, who + " what if " + w + " at " + s);
        // the same score by age and by body weight
        const st = T.stack(t, refs[t.id], { sex, variant }, r, s, u);
        for (const by of ["age", "weight"]) for (const [i, row] of st[by].rows.entries()) ok(row.share >= 0 && row.share <= 100 && /^(<1|\d+(\.9)?)%$/.test(row.text) && /^(Up to )?\d/.test(row.label) && !/NaN|undefined|null/.test(row.label + st[by].head) && (!i || row.label !== st[by].rows[i - 1].label), who + " " + by + " row " + JSON.stringify(row));
        for (const d of [1, -1]) { const b = T.bump(t, r, s, u, d); ok(b >= lim[0] - 1e-6 && b <= lim[1] + 1e-6, who + " bump " + b); }
      }
    }
  }
}
ok(groups > 300, "reached " + groups + " groups");
ok(/women\u2019s pull-up/.test(problem(() => T.pickGroup(B.pull_ups, refs.pull_ups, { sex: "f" }), "women's pull-ups are held back").message), "held message");

// Bench Press from the approved result page.
const men = T.pickGroup(B.bench_press, refs.bench_press, { sex: "m" });
eq(T.percentileText(T.rank(men, 315, "lb")), "65th", "315 lb");
eq(T.groupLine(men), "Male powerlifters \u00b7 18+ \u00b7 U.S. meets", "group line");
eq(T.sourceLine(men), "OpenPowerlifting \u00b7 2022\u201326", "source line");

// The rows under a result: every band once, youngest and lightest first, body weights in the visitor's own unit.
const stack = (id, a, v, u) => T.stack(B[id], refs[id], a, T.pickGroup(B[id], refs[id], a), v, u), labels = (l) => l.rows.map((x) => x.label).join("|");
const bs = stack("bench_press", { sex: "m" }, 253, "lb");
eq(labels(bs.age), "18\u201329|30\u201339|40\u201349|50\u201359|60\u201369|70+", "ages");
eq(labels(bs.weight), "Up to 130 lb|130\u2013146 lb|146\u2013163 lb|163\u2013183 lb|183\u2013205 lb|205\u2013231 lb|231\u2013265 lb|265+ lb", "weights in lb");
eq(labels(stack("bench_press", { sex: "f" }, 60, "kg").weight), "Up to 47 kg|47\u201352 kg|52\u201357 kg|57\u201363 kg|63\u201369 kg|69\u201376 kg|76\u201384 kg|84+ kg", "weights in kg");
ok(bs.weight.rows.every((x, i, l) => !i || x.share < l[i - 1].share), "the same bench beats fewer of the heavier lifters");
eq(bs.age.head, "Better than this % of male powerlifters", "what the numbers mean");
for (const [id, age, weight] of [["overhead_press", 0, 8], ["push_ups", 0, 0], ["pull_ups", 0, 0], ["plank", 0, 0], ["one_mile", 0, 0], ["run_5k", 2, 0], ["ffmi", 7, 0], ["height", 7, 0]]) { const x = stack(id, { sex: "m" }, id === "ffmi" ? 21 : id === "height" ? 70 : 100, T.unitOf(B[id], "imperial")); eq([x.age.rows.length, x.weight.rows.length].join(), [age, weight].join(), id + " rows"); }
// Each row is that group's own rank, and all rows count the same way round as the headline.
const band = Object.values(refs.bench_press).find((x) => x.d.cohort_id === "oplusa_bench_press" && x.d.group.sex === "male" && x.d.group.age_min === 40 && !x.d.group.bodyweight_class);
eq(bs.age.rows[2].text, Math.round(T.rank(band, 253, "lb").percentile) + "%", "40-49 is its own group's rank");
const lo = stack("resting_heart_rate", { sex: "m" }, 62, "bpm").age, up = stack("resting_heart_rate", { sex: "m" }, 95, "bpm").age;
ok(/^Lower than/.test(lo.head) && /^Higher than/.test(up.head) && lo.rows.every((x) => x.share > 50) && up.rows.every((x) => x.share > 50), "a low pulse counts who is higher, a high one who is lower");
const vo = stack("vo2_max", { sex: "m", age: 33, variant: "step" }, 45, "ml/kg/min").age; eq(vo.rows.filter((x) => x.mine).map((x) => x.label).join(), "30\u201334", "VO2 marks their own age band"); eq(vo.head, "Better than this % of Canadian men", "without saying your age");

// One-rep max: the 1-Rep Max calculator's own formula (Brzycki).
const calc = fs.readFileSync(path.join(ROOT, "1-rep-max-calculator/index.html"), "utf8") + fs.readFileSync(path.join(ROOT, "assets/js/calc.js"), "utf8");
ok(/36\s*\/\s*\(\s*37\s*-/.test(calc), "the 1RM page still uses Brzycki");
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
eq([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 99, 99.9].map(T.ordinal).join(" "), "1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 99th 99.9th", "ordinals");
eq(T.whole(100), 99.9, "never 100th"); eq(T.whole(99.6), 99, "99.6 is not rounded up to 100"); eq(T.whole(0.2), 1, "low end");
const five = T.pickGroup(B.run_5k, refs.run_5k, { sex: "m" });
ok(T.rank(five, 1200, "s").percentile > T.rank(five, 1500, "s").percentile && /^FASTER THAN/.test(T.caption(B.run_5k, T.rank(five, 1500, "s"), five)), "faster is better");
ok(T.axis(B.run_5k, five, "s", [1500]).reversed, "faster is to the right");

// The line under the chart names the people, and a shared picture never says "your".
const cap = (id, a, v, u, shared) => { const r = T.pickGroup(B[id], refs[id], a); return T.caption(B[id], T.rank(r, v, u), r, shared); };
eq(cap("bench_press", { sex: "m" }, 315, "lb"), "BETTER THAN 65% OF MALE POWERLIFTERS", "bench");
eq(cap("run_5k", { sex: "f" }, 1560, "s"), "FASTER THAN 98% OF WOMEN IN THIS RACE", "5K");
eq(cap("vo2_max", { sex: "m", age: 30, variant: "step" }, 45, "ml/kg/min").replace(/\d+%/, "N%"), "BETTER THAN N% OF CANADIAN MEN YOUR AGE", "VO2 is always by age");
eq(cap("vo2_max", { sex: "m", age: 30, variant: "step" }, 45, "ml/kg/min", true).replace(/\d+%/, "N%"), "BETTER THAN N% OF CANADIAN MEN 30\u201334", "VO2, shared");
eq(cap("ffmi", { sex: "m" }, 21.5, "kg/m2"), "MORE MUSCULAR THAN 68% OF U.S. MEN", "FFMI");
ok(/^LOWER THAN 8\d% OF U\.S\. WOMEN$/.test(cap("resting_heart_rate", { sex: "f" }, 62, "bpm")) && /^HIGHER THAN 9\d% OF U\.S\. WOMEN$/.test(cap("resting_heart_rate", { sex: "f" }, 95, "bpm")), "a pulse is lower or higher, never better: " + cap("resting_heart_rate", { sex: "f" }, 62, "bpm"));
ok(/^SMALLER THAN/.test(cap("waist_circumference", { sex: "m" }, 32, "in")) && /^LARGER THAN/.test(cap("waist_circumference", { sex: "m" }, 48, "in")), "waist says the side with more people");
eq(cap("pull_ups", { sex: "m" }, 0, "reps").replace(/\d+%/, "N%"), "TIED WITH N% OF MALE STUDENTS IN CHINA", "tied at zero");
// The What If: the difference, then the rank before and after.
const wi = (id, sex, now, then, u, o) => { const r = T.pickGroup(B[id], refs[id], { sex, ...o }); return T.changeText(T.change(B[id], r, now, then, u)); }, N = (x) => x.replace(/[\d.]+(%|st|nd|rd|th)/g, "N$1").replace(/N(st|nd|rd)/g, "Nth");
eq(N(wi("bench_press", "m", 315, 365, "lb")), "50 lb more, Top N% to Top N%", "what if"); eq(wi("bench_press", "m", 315, 315, "lb"), "Same as your result", "the same score");
eq(N(wi("run_5k", "m", 1560, 1400, "s")), "2:40 faster, Top N% to Top N%", "26:00 to 23:20"); eq(N(wi("run_5k", "m", 1400, 1445, "s")), "45 sec slower, Top N% to Top N%", "slower"); eq(N(wi("plank", "m", 60, 90, "s")), "30 sec longer, Nth to Nth percentile", "a plank is longer");
eq(N(wi("bench_press", "m", 315, 135, "lb")), "180 lb less, Nth to Nth percentile", "across the middle"); eq(N(wi("pull_ups", "m", 5, 6, "reps")), "1 more rep, Top N% to Top N%", "one rep"); eq(N(wi("resting_heart_rate", "m", 60, 50, "bpm")), "10 bpm lower, Lowest N% to N%", "a pulse is never better"); eq(N(wi("height", "m", 72, 74, "in")), "2 in taller, Tallest N% to N%", "height"); eq(N(wi("waist_circumference", "f", 30, 28, "in")), "2 in smaller, Smallest N% to N%", "waist");
eq(wi("bench_press", "m", 600, 660, "lb"), "60 lb more, Still top 0.1%", "nowhere left to go"); ok(/^\d+ lb more, Top 0\.\d% to Top 0\.\d%$/.test(wi("bench_press", "m", 500, 530, "lb")), "tenths under 1%: " + wi("bench_press", "m", 500, 530, "lb")); ok(!/0\.\d/.test(wi("plank", "m", 420, 540, "s")), "no tenths from 194 people: " + wi("plank", "m", 420, 540, "s"));
ok(/^46:10 faster, Slowest 0\.\d% to 3%$/.test(wi("marathon", "f", 27910, 25140, "s")), "the slow end: " + wi("marathon", "f", 27910, 25140, "s")); ok(/^50 lb more, Lowest 0\.\d% to \d%$/.test(wi("bench_press", "m", 135, 185, "lb")), "the low end: " + wi("bench_press", "m", 135, 185, "lb"));
// Whatever the two scores, the rank never moves the wrong way, and never says 0% or 100%.
for (const t of T.TESTS) for (const r of Object.values(refs[t.id])) { const u = T.unitOf(t, "imperial"), qs = [0.1, 0.6, 2, 15, 45, 55, 85, 98, 99.4, 99.9].map((q) => E.convert(r.rankToScore(q), r.unit, u));
  for (const a of qs) for (const b of qs) { const c = T.change(t, r, a, b, u), num = (x) => parseFloat((x.match(/[\d.]+/) || [])[0]); ok(!/(^| )0%|100%|100th|NaN|undefined/.test(c.from + " " + c.to), r.id + " " + JSON.stringify(c));
    if (c.from) { const up = T.rank(r, b, u).percentile > T.rank(r, a, u).percentile, w = c.from.split(" ")[0], grows = /^\d/.test(w) || w === (t.bottom || t.low || "Lowest"), card = [a, b].map((x) => T.percentileText(T.rank(r, x, u)));
      if (c.tail) eq(c.from + "|" + c.to + c.tail, card[0] + "|" + card[1] + " percentile", r.id + " says what the card says"); else if (w === "Top") ok((c.from === "Top 0.1%") === (card[0] === "99.9th") && (c.to === "Top 0.1%") === (card[1] === "99.9th"), r.id + " top 0.1% is the 99.9th: " + JSON.stringify(c) + card);
      ok((num(c.to) > num(c.from)) === (up === grows), r.id + " moves the right way: " + JSON.stringify(c)); } } }
// The label over the score, and the 1-Rep Max calculator's own formula.
eq([T.unitLabel(B.squat, "kg", true), T.unitLabel(B.squat, "lb"), T.unitLabel(B.push_ups, "reps"), T.unitLabel(B.grip_strength, "lb")].join(), "Est 1RM,1RM,reps,lb", "labels"); eq(Math.round(T.oneRepMax(225, 5)), 253, "225 x 5");

// The scale runs until the hill is down on both sides, whatever the units.
for (const t of T.TESTS) for (const r of Object.values(refs[t.id])) for (const sys of ["imperial", "metric"]) {
  const u = T.unitOf(t, sys), ax = T.axis(t, r, u, []), h = (v) => r.bell().height(E.convert(v, u, r.unit));
  ok(h(ax.lo) < 0.0201 && h(ax.hi) < 0.0201 && ax.ticks.length >= 3 && ax.ticks.length <= 7 && ax.ticks.every((k) => k.value >= 0 && k.value >= ax.lo && k.value <= ax.hi), r.id + " " + u + " axis: " + h(ax.lo).toFixed(3) + " " + h(ax.hi).toFixed(3) + " " + ax.ticks.map((k) => k.label).join(" "));
}

// The public data files carry no internal research notes.
const raw = JSON.stringify(docs);
["commercial_reuse", "status_reason", "small_group_note", "Do not launch", "recruitment"].forEach((w) => ok(!raw.includes(w), "public data has no " + w));

console.log(`rank-tests: ${pass} passed, ${fail} failed (${groups} group choices)`);
process.exit(fail ? 1 : 0);
