// How every adult in the world would score on each test. The numbers are in world-params.json, with where they come
// from in README.md ("Where Do You Rank?"). build-data.mjs turns this into the files the page loads.
//
// One group (a sex and an age range) is the sum of its single years of age, each weighted by how many people in the
// world are that age (UN World Population Prospects 2024, mid-2025).
//   lift   untrained + trained + advanced lifters, plus people who can't do the lift with a bar at all
//   reps   people who can't do one, and a log-normal spread of reps among those who can, untrained and trained
//   hold   the same for seconds, with "can't" spread over the first moments so the curve has no step in it
//   table  the worldwide percentiles are given; the ages are shifted copies whose weighted average is that table
// Lifters and runners (o.among) are the same sum over the people who lift or run: for a lift, the trained and advanced
// parts on their own; for the rest, the test's own "crowd" numbers. `share` is how many people of each age they are.
import { createRequire } from "node:module";
const E = createRequire(import.meta.url)("../../assets/js/rank-engine.js");
const up = (z) => E.ndtr(-z), down = (z) => E.ndtr(z);

export const zOf = (percent) => percent > 50 ? -E.ndtriExp(Math.log1p(-percent / 100)) : E.ndtriExp(Math.log(percent / 100));

// A part is [weight, z(x)]: that share of the group scores below x with probability ndtr(z(x)).
function mix(parts) {
  const live = parts.filter((p) => p[0] > 0), total = live.reduce((s, p) => s + p[0], 0);
  return {
    below: (x) => live.reduce((s, [w, z]) => s + w * down(z(x)), 0) / total,
    above: (x) => live.reduce((s, [w, z]) => s + w * up(z(x)), 0) / total
  };
}
const root = (median, spread) => (x) => (Math.sqrt(x) - Math.sqrt(median)) / (0.5 * spread * Math.sqrt(median));   // normal on the square root: a longer top than a bell, shorter than a log-normal
const log = (median, sigma) => (x) => Math.log(x / median) / sigma;

// People in the world by band: [[band index, weight]] for the ages lo to hi.
function bands(pop, starts, lo, hi) {
  const w = starts.map(() => 0);
  pop.forEach((n, i) => { const age = 18 + i; if (age >= lo && age <= hi) w[starts.findLastIndex((s) => s <= age)] += n; });
  return w.map((n, i) => [i, n]).filter((b) => b[1] > 0);
}

// Between the given percentiles: a monotone cubic (Fritsch-Carlson, as in PCHIP) for z against the score or its log.
// Past the ends it goes on in a straight line.
export function spline(X, Z) {
  const n = X.length, h = [], d = [], m = [];
  for (let i = 0; i < n - 1; i++) { h[i] = X[i + 1] - X[i]; d[i] = (Z[i + 1] - Z[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1];
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (a + b) / (a / d[i - 1] + b / d[i]);
  }
  return (x) => {
    if (x <= X[0]) return Z[0] + m[0] * (x - X[0]);
    if (x >= X[n - 1]) return Z[n - 1] + m[n - 1] * (x - X[n - 1]);
    let i = 0; while (X[i + 1] < x) i++;
    const t = (x - X[i]) / h[i], u = 1 - t;
    return (1 + 2 * t) * u * u * Z[i] + t * u * u * h[i] * m[i] + t * t * (3 - 2 * t) * Z[i + 1] + t * t * (t - 1) * h[i] * m[i + 1];
  };
}
function line(points) {      // straight lines through [z, score], score on a log scale; past the ends the last slope goes on
  const P = points.map(([z, s]) => [Math.log(s), z]).sort((a, b) => a[0] - b[0]);
  return (x) => { let i = 0; while (i < P.length - 2 && x > P[i + 1][0]) i++; return P[i][1] + (P[i + 1][1] - P[i][1]) * (x - P[i][0]) / (P[i + 1][0] - P[i][0]); };
}

function lift(t, s, who, kg, only) {
  const parts = [], size = kg ? Math.pow(kg / s.bodyweight, 0.6) : 1;
  // kg: people of about one body weight. The site never splits by it; tests/rank-tests.test.js uses it to check the lifts
  // against the strength levels on the 1-Rep Max calculator, whose levels are per body weight.
  // They are more alike than everybody: take out the part of the spread that body size makes
  const inside = (c) => kg ? Math.sqrt(c * c - 0.12 * 0.12) : c;
  for (const [i, w] of who) {
    const T = s.trained.share[i], A = s.advanced.share[i], U = only ? 0 : 1 - T - A, no = s.unable[i], g = s.untrained.age[i], h = s.trained.age[i];
    parts.push([w * U * no, log(0.2 * s.untrained.median * g * size, 0.5)],
      [w * U * (1 - no), root(s.untrained.median * g * size, inside(s.untrained.spread))],
      [w * T, root(s.trained.median * h * size, inside(s.trained.spread))],
      [w * A, log(s.advanced.median * h * size, inside(s.advanced.spread))]);
  }
  return mix(parts);
}
function able(s, who) {
  const no = [], yes = [];
  for (const [i, w] of who) for (const [k, share] of s.able ? [[s, 1]] : [[s.untrained, 1 - s.trained.share[i]], [s.trained, s.trained.share[i]]]) {
    no.push(w * share * (1 - k.able[i]));
    yes.push([w * share * k.able[i], log(k.median[i], k.sigma)]);
  }
  const can = yes.reduce((a, p) => a + p[0], 0), cannot = no.reduce((a, b) => a + b, 0);
  return { yes, unable: cannot / (can + cannot) };
}
function table(t, s, who, everyone) {
  const S = s.score, Zs = s.percent.map(zOf), pos = t.scale === "log" ? Math.log : (x) => x;
  const order = S.map((_, i) => i).sort((a, b) => S[a] - S[b]);
  const world = spline(order.map((i) => pos(S[i])), order.map((i) => t.faster ? -Zs[i] : Zs[i]));
  const shape = (i) => s.shape.points ? line(s.shape.points[i].map(([z, x]) => [t.faster ? -z : z, x]))
    // long_top: log-normal on a plain scale, for a score whose best are further above the middle than its worst are below it
    : s.shape.long_top ? (x) => x > 0 ? Math.max(-40, Math.log(x / s.shape.median[i]) * s.shape.median[i] / s.shape.sd[i]) : -40
    : t.scale === "log" ? (x) => (x - Math.log(s.shape.median[i])) * s.shape.median[i] / s.shape.sd[i] : (x) => (x - s.shape.median[i]) / s.shape.sd[i];
  const all = mix(everyone.map(([i, w]) => [w, shape(i)])), some = mix(who.map(([i, w]) => [w, shape(i)]));
  const whole = who.length === everyone.length && who.every((b, i) => b[1] === everyone[i][1]);
  return (score) => {      // z of this score in this group
    const z = world(pos(score));
    if (whole) return z;
    // move to the place on the shapes' own scale where the whole world has this same share below, and read the group there
    let a = pos(score) - 1, b = a + 2;
    const at = (x) => { const lo = all.below(x); return lo < 0.5 ? E.ndtriExp(Math.log(lo)) : -E.ndtriExp(Math.log(all.above(x))); };
    while (at(a) > z) a -= b - a; while (at(b) < z) b += b - a;
    for (let k = 0; k < 48; k++) { const c = (a + b) / 2; if (at(c) < z) a = c; else b = c; }
    const lo = some.below(a);
    return lo < 0.5 ? E.ndtriExp(Math.log(lo)) : -E.ndtriExp(Math.log(some.above(a)));
  };
}

// group(params, testId, sex, { lo, hi, kg, factor, among }) -> { z(x) } for a measured score or { below(k), above(k) } for whole reps:
// the shares strictly under k and strictly over k.
export function group(P, id, sex, o) {
  const t = P.tests[id], s = o.among && t.crowd ? t.crowd[sex] : t[sex], f = o.factor || 1;
  const only = (b) => o.among && s.share ? b.map(([i, w]) => [i, w * s.share[i]]).filter((p) => p[1] > 0) : b;
  const who = only(bands(P.population[sex], t.ages, o.lo, o.hi));
  if (t.model === "table") { const z = table(t, s, who, only(bands(P.population[sex], t.ages, 18, 200))); return { z: (x) => z(x / f) }; }
  if (t.model === "reps") {
    const { yes, unable } = able(s, who), m = mix(yes);      // someone who can do one but whose spread says 0.4 still did one
    return { unable, above: (k) => k < 0 ? 1 : (1 - unable) * (k === 0 ? 1 : m.above(k + 0.5)), below: (k) => k <= 0 ? 0 : unable + (1 - unable) * (k === 1 ? 0 : m.below(k - 0.5)) };
  }
  let m;
  if (t.model === "hold") { const { yes, unable } = able(s, who), n = yes.reduce((a, p) => a + p[0], 0); m = mix([...yes, [n * unable / (1 - unable), log(4, 0.7)]]); }
  else m = lift(t, s, who, o.kg, !!o.among);
  return { z: (x) => { const lo = m.below(x); return lo < 0.5 ? E.ndtriExp(Math.log(lo)) : -E.ndtriExp(Math.log(m.above(x))); } };
}
