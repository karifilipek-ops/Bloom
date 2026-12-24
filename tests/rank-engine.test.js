// Tests for assets/js/rank-engine.js and where-do-you-rank/data/*.json. Run: node tests/rank-engine.test.js   (no installs needed)
// tests/fixtures/rank-golden.json holds the answers of a second, separate version of the world model, in Python
// (tools/rank/make-golden.py), for every group on the site. This checks that the site's data gives the same ones.
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("../assets/js/rank-engine.js");
const G = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/rank-golden.json"), "utf8"));
const dataDir = path.join(__dirname, "../where-do-you-rank/data");
const P = JSON.parse(fs.readFileSync(path.join(__dirname, "../tools/rank/world-params.json"), "utf8"));
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; if (fail < 60) console.log("  FAIL", msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + "  got " + JSON.stringify(a) + " want " + JSON.stringify(b)); }
function refuses(fn, code, msg) { let c = null; try { fn(); } catch (e) { c = e instanceof RangeError ? e.code : String(e); } ok(c === code, msg + "  got " + c + " want " + code); }
function near(a, b, abs, rel, msg) { ok(Math.abs(a - b) <= abs && (rel >= 1e300 || Math.abs(a - b) <= rel * Math.abs(b)), msg + "  got " + a + " want " + b); }

// ---------- data files ----------
const METRICS = ["bench_press", "squat", "deadlift", "push_ups", "pull_ups", "vo2_max",
  "resting_heart_rate", "one_mile", "run_5k", "height", "ffmi", "arm_circumference", "waist_circumference"];
eq(fs.readdirSync(dataDir).sort(), METRICS.map((m) => m + ".json").sort(), "one data file per metric");
const refs = {};
for (const m of METRICS) {
  const doc = JSON.parse(fs.readFileSync(path.join(dataDir, m + ".json"), "utf8"));
  ok(doc.metric === m && doc.version === P.version, m + " metric and version");
  const protocols = doc.protocols.map((p) => p.protocol_id);
  eq(doc.sources.map((s) => s.source_id), [...P.tests[m].sources, "wpp"], m + " sources");
  ok(doc.sources.every((s) => s.title && s.attribution && /^https:\/\/(doi\.org\/10\.|population\.un\.org|wwwn\.cdc\.gov)/.test(s.url)), m + " sources can be opened");
  for (const d of doc.references) {
    ok(d.metric === m && protocols.includes(d.protocol_id) && d.valid_range.length === 2, d.ref_id + " has its protocol and limits");
  }
  Object.assign(refs, E.load(doc));
}
const all = Object.values(refs);
eq(Object.keys(refs).sort(), Object.keys(G.groups).sort(), "the same groups as the Python model");

// ---------- normal distribution and count models, far into the tails ----------
for (const [z, p, logp] of G.ndtr) {
  near(E.ndtr(z), p, 1e-15, 1e-12, "ndtr " + z);
  near(E.logNdtr(z), logp, Infinity, 1e-12, "logNdtr " + z);
}
near(E.logNdtr(-40), -804.608442013754, Infinity, 1e-12, "logNdtr past where ndtr reaches 0");
for (const [y, z] of G.ndtri_exp) near(E.ndtriExp(y), z, 1e-12, 1e-9, "ndtriExp " + y);
ok(E.ndtriExp(0) === Infinity && E.ndtriExp(-Infinity) === -Infinity, "ndtriExp ends");
near(E.logNdtr(E.ndtriExp(-50000)), -50000, Infinity, 1e-14, "ndtriExp undoes logNdtr at -50000 (scipy is off by 3e-10 there)");
{      // rep counts: the shares above 0, 1, 2, then the same step down for every rep after that
  const d = E.countDistribution({ more: [0.6, 0.3, 0.06], keep: 0.5 });
  eq([-1, 0, 1, 2, 3, 4].map((k) => +d.sf(k).toFixed(12)), [1, 0.6, 0.3, 0.06, 0.03, 0.015], "shares above");
  eq([-1, 0, 1, 2, 3].map((k) => +d.pmf(k).toFixed(12)), [0, 0.4, 0.3, 0.24, 0.03], "shares at"); near(d.cdf(1), 0.7, 1e-12, 1, "share up to 1");
}

// ---------- every group against the Python version ----------
let rows = 0, worst = 0;
for (const [id, list] of Object.entries(G.groups)) for (const [x, smaller, equal] of list) {
  const s = refs[id].shares(x), r = refs[id].scoreToRank(x), at = id + " " + x;
  rows++; worst = Math.max(worst, Math.abs(s.smaller - smaller), Math.abs(s.equal - equal));
  near(s.smaller, smaller, 0.005, 1e300, at + " share below"); near(s.equal, equal, 0.005, 1e300, at + " share tied");
  ok(r.worseShare === (refs[id].direction === "lower_better" ? s.larger : s.smaller) && r.percentile === 100 * r.worseShare && Math.abs(r.worseShare + r.topShare - 1) < 1e-12, at + " adds up");
}
for (const r of all) for (const p of [0.1, 5, 50, 95, 99.9]) { const x = r.rankToScore(p); if (r.kind === "continuous" && !r.resolution) near(r.scoreToRank(Math.min(Math.max(x, r.d.valid_range[0]), r.d.valid_range[1])).percentile, x < r.d.valid_range[0] || x > r.d.valid_range[1] ? r.scoreToRank(x < r.d.valid_range[0] ? r.d.valid_range[0] : r.d.valid_range[1]).percentile : p, 1e-6, 1, r.id + " there and back at " + p); }

// ---------- common sense ----------
// What each number has to mean when the crowd is every adult on Earth. [test, sex, score, unit, at least %, at most %]
const world = (id, sex, v, u) => { const r = refs[id + "." + sex + ".18plus"]; return r.scoreToRank(E.convert(v, u, r.unit)).percentile; };
for (const [id, sex, v, u, lo, hi] of [
  ["squat", "male", 315, "lb", 98.5, 99.9], ["squat", "male", 135, "lb", 35, 65], ["squat", "female", 185, "lb", 98, 99.95], ["deadlift", "male", 315, "lb", 95, 99.5], ["deadlift", "female", 225, "lb", 98.5, 99.95],
  ["bench_press", "male", 225, "lb", 98, 99.8], ["bench_press", "male", 135, "lb", 70, 90], ["bench_press", "male", 45, "lb", 3, 20], ["bench_press", "female", 95, "lb", 97, 99.8],
  ["push_ups", "male", 20, "reps", 65, 85], ["push_ups", "female", 10, "reps", 88, 98], ["pull_ups", "male", 10, "reps", 90, 98], ["pull_ups", "female", 1, "reps", 96, 99.5],
  ["vo2_max", "male", 50, "ml/kg/min", 90, 98], ["one_mile", "male", 360, "s", 97, 99.8], ["run_5k", "male", 1500, "s", 90, 98], ["run_5k", "female", 1800, "s", 95, 99.5],
  ["height", "male", 72, "in", 93, 98], ["height", "female", 64, "in", 74, 86], ["ffmi", "male", 22, "kg/m2", 85, 96],
  ["arm_circumference", "male", 15, "in", 92, 97], ["waist_circumference", "male", 34, "in", 45, 58], ["resting_heart_rate", "male", 60, "bpm", 6, 20]
]) { const p = world(id, sex, v, u); ok(p >= lo && p <= hi, `${id} ${sex} ${v} ${u} beats ${p.toFixed(1)}%, expected ${lo} to ${hi}`); }
// Older people score lower on every test of strength and fitness.
for (const id of ["bench_press", "squat", "deadlift", "push_ups", "pull_ups", "vo2_max", "one_mile", "run_5k"]) for (const sex of ["male", "female"]) {
  const x = refs[id + "." + sex + ".18plus"].rankToScore(75) || 1, rank = (t) => refs[id + "." + sex + "." + t].scoreToRank(x).percentile;
  ok(rank("70plus") > rank("60-69") && rank("60-69") > rank("50-59") && rank("50-59") > rank("40-49"), id + " " + sex + " gets rarer with age");
}
// VO2 max by age: the middle 90% of each age has to sit about where measured people of that age do. Lowest and highest of the
// 5th and of the 95th percentiles in China (doi.org/10.3390/jcm11164904) and the US (doi.org/10.1016/j.mayocp.2015.07.026).
for (const [sex, rows] of Object.entries({
  male: { "18-29": [19.1, 29, 50.7, 66.3], "30-39": [19, 27.2, 41.6, 59.8], "40-49": [18.9, 24.2, 36.7, 55.6], "50-59": [17.2, 20.9, 33.5, 50.7], "60-69": [14.9, 17.4, 31.9, 43] },
  female: { "18-29": [20.9, 21.7, 41.7, 56], "30-39": [18.4, 19, 34.2, 45.8], "40-49": [16.7, 17, 32.7, 41.7], "50-59": [16, 16.5, 31, 35.9], "60-69": [12.3, 13.4, 29.2, 29.4] }
})) for (const [age, [a, b, c, d]] of Object.entries(rows)) {
  const r = refs["vo2_max." + sex + "." + age], lo = r.rankToScore(5), hi = r.rankToScore(95);
  ok(lo > a - 2.5 && lo < b + 2.5 && hi > c - 1 && hi < d + 1, `VO2 max ${sex} ${age}: 5th ${lo.toFixed(1)} and 95th ${hi.toFixed(1)} are near the studies'`);
}
{ const p = refs["vo2_max.male.60-69"].scoreToRank(44).percentile; ok(p > 98.5 && p < 99.6, "a 44 in a man's sixties is about the top 1%, not the top 0.1%: " + p.toFixed(2)); }

// ---------- times, units, text ----------
eq(["6:05", "1:02:03", "5:59.5", " 3:00 ", "45", "0:59", 61.5].map(E.parseTime), [365, 3723, 359.5, 180, 45, 59, 61.5], "parseTime");
for (const t of ["6:60", "1:60:00", "-6:05", "6:-5", "", "abc", "6:", ":30", "6m", "Infinity"]) refuses(() => E.parseTime(t), "time", "parseTime refuses '" + t + "'");
eq([E.convert(100, "lb", "kg"), E.convert(1, "in", "cm"), E.convert(6, "ft", "cm"), E.convert(1.8, "m", "cm"), E.convert(2, "min", "s"), E.convert(5, "bpm", "bpm")],
  [45.359237, 2.54, 182.88, 180, 120, 5], "convert");
near(E.convert(45.359237, "kg", "lb"), 100, 1e-12, 1, "kg back to lb");
refuses(() => E.convert(1, "lb", "cm"), "unit", "no lb to cm");
refuses(() => E.convert(1, "constructor", "cm"), "unit", "unit names are looked up safely");
for (const [x, unit, text] of G.format) eq(E.formatScore(x, unit), text, "formatScore " + x + " " + unit);

// ---------- entries that can't be ranked ----------
const bench = refs["bench_press.male.18plus"], pull = refs["pull_ups.male.18plus"], mile = refs["one_mile.male.18plus"];
for (const v of [0, -5, NaN, Infinity, "", "abc", null, undefined, "12kg"]) refuses(() => bench.scoreToRank(v), "number", "bench refuses " + v);
refuses(() => bench.scoreToRank(501), "range", "bench over the valid range");
refuses(() => bench.scoreToRank(100, "cm"), "unit", "bench in cm");
refuses(() => pull.scoreToRank(7.5), "whole", "half a pull-up");
refuses(() => pull.scoreToRank(-1), "number", "negative pull-ups");
refuses(() => mile.scoreToRank("6:75"), "time", "bad mile time");
refuses(() => mile.scoreToRank("1:00"), "range", "a one minute mile");
for (const p of [0, 100, -1, 101, NaN]) refuses(() => bench.rankToScore(p), "percentile", "rankToScore refuses " + p);
eq(bench.scoreToRank("315", "lb").percentile, bench.scoreToRank(315 * 0.45359237).percentile, "lb and kg agree");
eq(mile.scoreToRank("6:00").percentile, mile.scoreToRank(360).percentile, "text and seconds agree");
ok(pull.scoreToRank(0).worseShare === 0 && pull.scoreToRank(0).topShare === 1, "zero pull-ups: nobody is worse");

// ---------- better scores never rank lower; the slope of F is right ----------
function simpson(f, a, b, n) { let s = f(a) + f(b); for (let i = 1; i < n; i++) s += f(a + (b - a) * i / n) * (i % 2 ? 4 : 2); return s * (b - a) / n / 3; }
let worstArea = 0;
for (const r of all) {
  const [lo, hi] = r.d.valid_range, sign = r.direction === "lower_better" ? -1 : 1, steps = r.kind === "count" ? hi - lo : 600;
  let prev = null, down = 0, negative = 0;
  for (let i = 0; i <= steps; i++) {
    const x = lo + (hi - lo) * i / steps, w = sign * r.scoreToRank(x).worseShare;
    if (prev !== null && w < prev - 1e-15) down++;
    if (r.density(x) < 0) negative++;
    prev = w;
  }
  ok(down === 0 && negative === 0, r.id + " rank goes the wrong way at " + down + " steps; negative density at " + negative);
  if (r.kind === "count") {
    let sum = 0;
    for (let k = 0; k <= 2000; k++) sum += r.density(k);
    near(sum, 1, 1e-9, 1, r.id + " counts add to 1");
    ok(r.density(2.5) === 0 && r.density(-1) === 0, r.id + " no share between counts");
    continue;
  }
  const f = (x) => r.density(x), n = r.x.length - 1, low = Math.max(r.invZ(-6), r.x[0] * 1e-6);
  let top = 6;
  while (r.invZ(top) > r.x[n] * 50) top -= 0.25;       // some upper tails never reach z = 6
  // Areas by magnitude: both tails in log x, then each pair of knots.
  let area = simpson((u) => f(Math.exp(u)) * Math.exp(u), Math.log(low), Math.log(r.x[0]), 800) + E.ndtr(r.zscore(low));
  for (let i = 0; i < n; i++) area += simpson(f, r.x[i], r.x[i + 1], 60);
  area += simpson((u) => f(Math.exp(u)) * Math.exp(u), Math.log(r.x[n]), Math.log(r.invZ(top)), 800) + E.ndtr(-top);
  worstArea = Math.max(worstArea, Math.abs(area - 1));
  near(area, 1, 1e-6, 1, r.id + " density adds to 1");
}

// ---------- the drawn curve ----------
// Every group the page draws (all ages of one sex) is one clean bell: up once, down once, no shoulder, and close to the group's real shares.
let worstBell = 0, misses = [];
for (const r of all.filter((x) => x.d.default)) {
  const b = r.bell(), lo = b.edge(0.02, -1), hi = b.edge(0.02, 1), ys = [], n = 600;
  for (let i = 0; i <= n; i++) ys.push(b.height(lo + (hi - lo) * i / n));
  let turns = 0, bends = 0, way = 0, bend = 0;
  for (let i = 1; i <= n; i++) { const d = Math.sign(ys[i] - ys[i - 1]); if (d && way && d !== way) turns++; if (d) way = d; }
  for (let i = 1; i < n; i++) { const c = ys[i + 1] - 2 * ys[i] + ys[i - 1], s = Math.abs(c) < 1e-7 ? 0 : Math.sign(c); if (s && bend && s !== bend) bends++; if (s) bend = s; }
  ok(ys.every((y) => y >= 0 && y <= 1 + 1e-9) && lo < b.mode && b.mode < hi && (r.kind === "count" || lo > 0), r.id + " bell is finite and holds its peak");
  ok(turns === 1 && bends <= 2, r.id + " is one bell: " + turns + " turns, " + bends + " bends");
  const most = r.kind === "count" && r.dist.cdf(0) > 0.5;       // more than half score zero: a narrow hill with a long tail
  ok(Math.abs(ys[0] - 0.02) < 1e-6 && (most ? ys[n] > 0 && ys[n] <= 0.02 : Math.abs(ys[n] - 0.02) < 1e-6), r.id + " comes down on both sides: " + ys[0] + " " + ys[n]);
  let miss = 0, area = 0;
  if (r.kind === "count") for (let k = 0; k < 200; k++) miss = Math.max(miss, Math.abs(b.share(k + 0.5) - r.dist.cdf(k)));
  else for (let q = 1; q < 100; q++) miss = Math.max(miss, Math.abs(b.share(r.rankToScore(r.direction === "lower_better" ? 100 - q : q)) - q / 100));
  for (let i = 1; i <= n; i++) area += (b.density(lo + (hi - lo) * i / n) + b.density(lo + (hi - lo) * (i - 1) / n)) / 2 * (hi - lo) / n;
  near(area, b.share(hi) - b.share(lo), 1e-4, 1, r.id + " height and share agree");
  misses.push(miss); worstBell = Math.max(worstBell, miss);
  // Women who do one pull-up are in the top 2%, and the drawing once put them beside the peak (a tester, Dec 2026).
  if (r.kind === "count" && r.dist.cdf(0) > 0.35) ok(Math.abs(b.mode) < 0.01, r.id + " peaks at zero");
  if (most) for (let k = 0; k < 100; k++) if (r.dist.sf(k - 1) < 0.1 && k) ok(b.height(k) < 0.25, r.id + ": " + k + " reps is top " + (100 * r.dist.sf(k - 1)).toFixed(0) + "% and drawn " + (100 * b.height(k)).toFixed(0) + "% up the hill");
  ok(miss < 0.16, r.id + " bell is " + miss.toFixed(3) + " off the real shares");
}
misses.sort((x, y) => x - y);
ok(misses[misses.length >> 1] < 0.05, "half the bells are within 5 points everywhere: " + misses[misses.length >> 1]);

console.log(rows + " scores in " + all.length + " groups, never more than " + (100 * worst).toFixed(2) + " points from the Python version");
console.log("largest area error: density " + worstArea.toExponential(1) + "; drawn bell against real shares: median " + misses[misses.length >> 1].toFixed(3) + ", worst " + worstBell.toFixed(3));
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
