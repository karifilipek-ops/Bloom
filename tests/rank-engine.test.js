// Tests for assets/js/rank-engine.js and where-do-you-rank/data/*.json. Run: node tests/rank-engine.test.js   (no installs needed)
// tests/fixtures/rank-golden.json holds what the package's own Python engine returns for every group on the site
// (made by tools/rank/make-golden.py). This checks that the JavaScript port gives the same answers.
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("../assets/js/rank-engine.js");
const G = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/rank-golden.json"), "utf8"));
const dataDir = path.join(__dirname, "../where-do-you-rank/data");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; if (fail < 60) console.log("  FAIL", msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + "  got " + JSON.stringify(a) + " want " + JSON.stringify(b)); }
function refuses(fn, code, msg) { let c = null; try { fn(); } catch (e) { c = e instanceof RangeError ? e.code : String(e); } ok(c === code, msg + "  got " + c + " want " + code); }
function near(a, b, abs, rel, msg) { ok(Math.abs(a - b) <= abs && Math.abs(a - b) <= rel * Math.abs(b), msg + "  got " + a + " want " + b); }

// ---------- data files ----------
const METRICS = ["bench_press", "squat", "deadlift", "overhead_press", "push_ups", "pull_ups", "plank", "grip_strength", "vo2_max",
  "resting_heart_rate", "one_mile", "run_5k", "run_10k", "marathon", "height", "ffmi", "arm_circumference", "waist_circumference", "lean_body_mass"];
eq(fs.readdirSync(dataDir).sort(), METRICS.map((m) => m + ".json").sort(), "one data file per metric");
const refs = {};
for (const m of METRICS) {
  const doc = JSON.parse(fs.readFileSync(path.join(dataDir, m + ".json"), "utf8"));
  ok(doc.metric === m && doc.version === "1.0.0", m + " metric and version");
  const protocols = doc.protocols.map((p) => p.protocol_id), sources = doc.sources.map((s) => s.source_id);
  for (const d of doc.references) {
    ok(d.metric === m && protocols.includes(d.protocol_id) && d.source_ids.every((s) => sources.includes(s)), d.ref_id + " has its protocol and sources");
  }
  Object.assign(refs, E.load(doc));
}
const all = Object.values(refs);
eq(Object.keys(refs).sort(), Object.keys(G.groups).sort(), "the same groups as the package");

// ---------- normal distribution and count models, far into the tails ----------
for (const [z, p, logp] of G.ndtr) {
  near(E.ndtr(z), p, 1e-15, 1e-12, "ndtr " + z);
  near(E.logNdtr(z), logp, Infinity, 1e-12, "logNdtr " + z);
}
near(E.logNdtr(-40), -804.608442013754, Infinity, 1e-12, "logNdtr past where ndtr reaches 0");
for (const [y, z] of G.ndtri_exp) near(E.ndtriExp(y), z, 1e-12, 1e-9, "ndtriExp " + y);
ok(E.ndtriExp(0) === Infinity && E.ndtriExp(-Infinity) === -Infinity, "ndtriExp ends");
near(E.logNdtr(E.ndtriExp(-50000)), -50000, Infinity, 1e-14, "ndtriExp undoes logNdtr at -50000 (scipy is off by 3e-10 there)");
for (const { model, rows } of G.counts) {
  const d = E.countDistribution(model);
  for (const [k, pmf, cdf, sf] of rows) {
    const at = model.family + " r=" + model.r + " k=" + k;
    near(d.pmf(k), pmf, 1e-12, model.family === "disc_bcn" ? 1e-6 : 1e-10, at + " pmf");
    near(d.cdf(k), cdf, 1e-12, 1e-10, at + " cdf");
    near(d.sf(k), sf, 1e-12, 1e-10, at + " sf");
  }
}
refuses(() => E.countDistribution({ family: "poisson" }), "data", "unknown count family");

// ---------- every group against the Python engine ----------
const col = Object.fromEntries(G.columns.map((c, i) => [c, i]));
let rows = 0, refused = 0, worst = 0, worstRel = 0, worstScore = 0;
for (const [id, g] of Object.entries(G.groups)) {
  const r = refs[id];
  g.at.forEach((want, i) => {
    const got = r.rankToScore(G.percentiles[i]);
    near(got, want, Infinity, 1e-9, id + " score at " + G.percentiles[i]);
    if (want) worstScore = Math.max(worstScore, Math.abs(got / want - 1));
  });
  for (const row of g.rows) {
    const at = id + " " + row[0];
    let got = null, error = null;
    rows++;
    try { got = r.scoreToRank(row[0]); } catch (e) { error = e.message; }
    if (row.length === 2) { refused++; eq(error, row[1], at + " error text"); continue; }
    if (!got) { ok(false, at + " threw " + error); continue; }
    for (const [key, c] of [["worseShare", "worse"], ["tiedShare", "tied"], ["betterShare", "better"]]) {
      const want = row[col[c]];
      near(got[key], want, 1e-9, 1e-6, at + " " + c);
      worst = Math.max(worst, Math.abs(got[key] - want));
      if (want) worstRel = Math.max(worstRel, Math.abs(got[key] / want - 1));
    }
    near(got.percentile, row[col.percentile], 1e-7, 1e-6, at + " percentile");
    near(got.topShareRange[0], row[col.top_low], 1e-9, 1e-6, at + " low end of the range");
    near(got.topShareRange[1], row[col.top_high], 1e-9, 1e-6, at + " high end of the range");
    eq([got.region, got.method, got.status, got.confidence, got.estimated, got.display],
      ["region", "method", "status", "confidence", "estimated", "display"].map((c) => row[col[c]]), at);
    ok(got.topShare === got.tiedShare + got.betterShare && Math.abs(got.worseShare + got.topShare - 1) < 1e-12, at + " shares add to 1");
  }
}

// ---------- the 19 worked examples, as printed ----------
eq(G.examples.length, 19, "19 worked examples");
for (const x of G.examples) {
  const r = refs[x.ref_id], cut = x.example_input.lastIndexOf(" ");
  const timed = r.unit === "s";
  const got = timed ? r.scoreToRank(x.example_input) : r.scoreToRank(x.example_input.slice(0, cut), x.example_input.slice(cut + 1));
  eq([got.display, got.group, got.region, got.method, got.confidence, got.status], [x.display, x.comparison_group, x.region, x.method, x.confidence, x.status], x.metric + " " + x.example_input);
  near(got.percentile, +x.percentile, 1e-6, 1e-6, x.metric + " percentile");
  near(100 * got.topShare, +x.top_share_pct, 1e-6, 1e-6, x.metric + " top share");
  eq([95, 99].map((p) => E.formatScore(r.rankToScore(p), r.unit)), [x.score_at_percentile_95, x.score_at_percentile_99], x.metric + " P95 and P99");
}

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
const bench = refs["bench_press.oplusa_bench_press.male_18-plus"], pull = refs["pull_ups.cnssch19_pullups.male_19-22"], mile = refs["one_mile.oru_mile.male_17-25_ran"];
for (const v of [0, -5, NaN, Infinity, "", "abc", null, undefined, "12kg"]) refuses(() => bench.scoreToRank(v), "number", "bench refuses " + v);
refuses(() => bench.scoreToRank(501), "range", "bench over the valid range");
refuses(() => bench.scoreToRank(100, "cm"), "unit", "bench in cm");
refuses(() => pull.scoreToRank(7.5), "whole", "half a pull-up");
refuses(() => pull.scoreToRank(-1), "number", "negative pull-ups");
refuses(() => mile.scoreToRank("6:75"), "time", "bad mile time");
refuses(() => mile.scoreToRank("1:00"), "range", "a one minute mile");
for (const p of [0, 100, -1, 101, NaN]) refuses(() => bench.rankToScore(p), "percentile", "rankToScore refuses " + p);
eq(bench.scoreToRank("315", "lb").display, bench.scoreToRank(315 * 0.45359237).display, "lb and kg agree");
eq(mile.scoreToRank("6:00").percentile, mile.scoreToRank(360).percentile, "text and seconds agree");
ok(pull.scoreToRank(0).worseShare === 0 && pull.scoreToRank(0).topShare === 1, "zero pull-ups: nobody is worse");
near(bench.logTail(1000).larger, E.logNdtr(-bench.zscore(1000)), 1e-12, 1, "logTail");

// ---------- groups a person fits ----------
for (const [[metric, sex, age, bodyweightKg], want] of G.eligible) {
  eq(E.eligibleGroups(refs, metric, { sex, age, bodyweightKg }).map((r) => r.id), want, "eligibleGroups " + [metric, sex, age, bodyweightKg]);
}
eq(E.eligibleGroups(all, "height", { sex: "male", age: 30 }).map((r) => r.id), E.eligibleGroups(refs, "height", { sex: "male", age: 30 }).map((r) => r.id), "array or object of references");
for (const [sex, kg, want] of G.bodyweight_class) eq(E.bodyweightClass(sex, kg), want, "bodyweightClass " + sex + " " + kg);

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
// Every group draws as one clean bell: up once, down once, no shoulder, and close to the group's real shares.
let worstBell = 0, misses = [];
for (const r of all) {
  const b = r.bell(), lo = b.edge(0.02, -1), hi = b.edge(0.02, 1), ys = [], n = 600;
  for (let i = 0; i <= n; i++) ys.push(b.height(lo + (hi - lo) * i / n));
  let turns = 0, bends = 0, way = 0, bend = 0;
  for (let i = 1; i <= n; i++) { const d = Math.sign(ys[i] - ys[i - 1]); if (d && way && d !== way) turns++; if (d) way = d; }
  for (let i = 1; i < n; i++) { const c = ys[i + 1] - 2 * ys[i] + ys[i - 1], s = Math.abs(c) < 1e-7 ? 0 : Math.sign(c); if (s && bend && s !== bend) bends++; if (s) bend = s; }
  ok(ys.every((y) => y >= 0 && y <= 1 + 1e-9) && lo < b.mode && b.mode < hi && (r.kind === "count" || lo > 0), r.id + " bell is finite and holds its peak");
  ok(turns === 1 && bends <= 2, r.id + " is one bell: " + turns + " turns, " + bends + " bends");
  ok(Math.abs(ys[0] - 0.02) < 1e-6 && Math.abs(ys[n] - 0.02) < 1e-6, r.id + " comes down on both sides: " + ys[0] + " " + ys[n]);
  let miss = 0, area = 0;
  if (r.kind === "count") for (let k = 0; k < 200; k++) miss = Math.max(miss, Math.abs(b.share(k + 0.5) - r.dist.cdf(k)));
  else for (let q = 1; q < 100; q++) miss = Math.max(miss, Math.abs(b.share(r.rankToScore(r.direction === "lower_better" ? 100 - q : q)) - q / 100));
  for (let i = 1; i <= n; i++) area += (b.density(lo + (hi - lo) * i / n) + b.density(lo + (hi - lo) * (i - 1) / n)) / 2 * (hi - lo) / n;
  near(area, b.share(hi) - b.share(lo), 1e-4, 1, r.id + " height and share agree");
  misses.push(miss); worstBell = Math.max(worstBell, miss);
  ok(miss < 0.1, r.id + " bell is " + miss.toFixed(3) + " off the real shares");
}
misses.sort((x, y) => x - y);
ok(misses[misses.length >> 1] < 0.02, "half the bells are within 2 points everywhere: " + misses[misses.length >> 1]);

console.log(rows + " scores in " + all.length + " groups (" + refused + " refused by both engines)");
console.log("largest difference from Python: share " + worst.toExponential(1) + ", relative share " + worstRel.toExponential(1) + ", relative score " + worstScore.toExponential(1));
console.log("largest area error: density " + worstArea.toExponential(1) + "; drawn bell against real shares: median " + misses[misses.length >> 1].toFixed(3) + ", worst " + worstBell.toFixed(3));
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
