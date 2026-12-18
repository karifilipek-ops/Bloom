// Tests for assets/js/trend.js. Run: node tests/trend.test.js   (no installs needed)
"use strict";
const T = require("../assets/js/trend.js");
const LB = T.KG_PER_LB;
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }

// ---------- synthetic weigh-ins ----------
function rng(seed) {                                   // mulberry32: repeatable random numbers
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()); }
// Steady 1 lb/week loss (120 days), plateau (45 days), faster 2 lb/week loss (60 days). Daily noise SD 1.3 lb that
// partly carries over between days (AR(1), phi 0.5); occasional +1.5 to +3.5 lb spikes; 15% of days missing.
const PHASES = [{ days: 120, lbPerWeek: -1 }, { days: 45, lbPerWeek: 0 }, { days: 60, lbPerWeek: -2 }];
function synth(seed, start = "2025-01-01", startLb = 200) {
  const r = rng(seed), out = [], truth = [];
  let w = startLb, e = 0, n = T.dayNum(start), phi = 0.5, sd = 1.3, phaseOf = [];
  for (const p of PHASES) for (let i = 0; i < p.days; i++) phaseOf.push(p);
  phaseOf.forEach((p, i) => {
    if (i > 0) w += p.lbPerWeek / 7;
    e = phi * e + Math.sqrt(1 - phi * phi) * sd * gauss(r);
    const spike = r() < 0.07 ? 1.5 + 2 * r() : 0;
    truth.push({ date: T.dateStr(n + i), lb: w, phase: PHASES.indexOf(p) });
    if (r() >= 0.15) out.push({ date: T.dateStr(n + i), kg: (w + e + spike) * LB });
  });
  return { weighins: out, truth, end: T.dateStr(n + phaseOf.length - 1) };
}

// "Today's trend" on each day = what the person would have seen that day = the filtered level (causal), so one
// run gives every day's answer. Compare against: the raw weigh-in that day, and a trailing 7-day average.
function evaluate(seed) {
  const s = synth(seed), res = T.compute(s.weighins, { today: s.end });
  const byDate = new Map(s.weighins.map(w => [w.date, w.kg / LB]));
  let eT = 0, eRaw = 0, eAvg = 0, n = 0, bias = 0, nb = 0;
  res.days.forEach((d, i) => {
    if (i < 14) return;                               // let every method warm up
    const truth = s.truth[i].lb, raw = byDate.get(d.date);
    if (raw == null) return;                          // compare on days that have a weigh-in (raw needs one)
    const win = []; for (let k = i - 6; k <= i; k++) { const v = byDate.get(s.truth[k].date); if (v != null) win.push(v); }
    const avg = win.reduce((a, b) => a + b, 0) / win.length;
    eT += Math.abs(d.filtered / LB - truth); eRaw += Math.abs(raw - truth); eAvg += Math.abs(avg - truth); n++;
    if (s.truth[i].phase === 0 && i >= 21) { bias += d.filtered / LB - truth; nb++; }
  });
  return { trend: eT / n, raw: eRaw / n, avg7: eAvg / n, bias: bias / nb };
}

console.log("1. Accuracy on synthetic data (20 runs)");
const runs = Array.from({ length: 20 }, (_, i) => evaluate(1000 + i));
const mean = k => runs.reduce((a, r) => a + r[k], 0) / runs.length;
const m = { trend: mean("trend"), raw: mean("raw"), avg7: mean("avg7"), bias: mean("bias") };
console.log(`      average error (lb): trend ${m.trend.toFixed(2)}, raw weigh-in ${m.raw.toFixed(2)}, 7-day average ${m.avg7.toFixed(2)}`);
console.log(`      average bias during steady 1 lb/week loss: ${m.bias >= 0 ? "+" : ""}${m.bias.toFixed(2)} lb (worst run ${Math.max(...runs.map(r => Math.abs(r.bias))).toFixed(2)})`);
ok(m.trend < m.raw, "trend beats the raw weigh-ins");
ok(m.trend < m.avg7, "trend beats a 7-day average");
ok(Math.abs(m.bias) < 0.6, "bias during steady loss under 0.6 lb");
ok(runs.every(r => r.trend < r.raw), "trend beats raw in every one of the 20 runs");

console.log("2. Rate and change");
{
  const s = synth(7), res = T.compute(s.weighins, { today: s.end });
  const wk = res.weeklyRate / LB;
  console.log(`      weekly rate at the end (true -2.0 lb/week): ${wk.toFixed(2)}; normal swing ${(res.swing / LB).toFixed(2)} lb`);
  ok(wk < -1.2 && wk > -2.8, "weekly rate near the true -2 lb/week");
  ok(res.swing / LB > 0.8 && res.swing / LB < 2.6, "normal swing in a sensible range");
  const truth30 = s.truth[s.truth.length - 1].lb - s.truth[s.truth.length - 31].lb;
  ok(Math.abs(res.change.d30 / LB - truth30) < 2, `30-day change ${(res.change.d30 / LB).toFixed(1)} lb vs true ${truth30.toFixed(1)}`);
}

console.log("3. Edge cases");
function finite(res) {
  return res.days.every(d => [d.filtered, d.smoothed, d.rate, d.variance].every(Number.isFinite)) &&
    Number.isFinite(res.trend) && (res.weeklyRate == null || Number.isFinite(res.weeklyRate)) &&
    Object.values(res.change).every(v => v == null || Number.isFinite(v)) && (res.swing == null || Number.isFinite(res.swing));
}
{
  const one = T.compute([{ date: "2026-12-01", kg: 90 }], { today: "2026-12-04" });
  ok(one && finite(one) && Math.abs(one.trend - 90) < 1e-9 && one.weeklyRate === null && one.swing === null && one.days.length === 4,
    "single entry: trend = that weight, no rate or swing yet, carried to today");
  ok(T.compute([], { today: "2026-12-04" }) === null, "no entries: null");
  const gap = [];
  for (let i = 0; i < 20; i++) gap.push({ date: T.dateStr(T.dayNum("2026-01-01") + i), kg: (200 - i / 7) * LB });
  for (let i = 50; i < 70; i++) gap.push({ date: T.dateStr(T.dayNum("2026-01-01") + i), kg: (195 - (i - 50) / 7) * LB });
  const g = T.compute(gap, { today: "2026-03-12" });
  const mid = g.days[35].smoothed / LB;
  ok(finite(g) && mid < 199 && mid > 193, `30-day gap: no NaN, trend bridges the gap sensibly (${mid.toFixed(1)} lb mid-gap)`);
  const base = synth(3).weighins.slice(0, 60);
  const edited = base.map(w => w.date === base[30].date ? { date: w.date, kg: w.kg + 2 * LB } : w)
    .concat([{ date: T.dateStr(T.dayNum(base[0].date) - 5), kg: base[0].kg }]);   // back-dated entry before the first
  const e1 = T.compute(base, { today: base[59].date }), e2 = T.compute(edited.reverse(), { today: base[59].date });
  ok(finite(e2) && e2.firstDate < e1.firstDate && Math.abs(e2.trend - e1.trend) < 1.5 * LB,
    "back-dated entry and an edit: no NaN, input order doesn't matter, trend moves only a little");
  const dup = T.compute([{ date: "2026-05-01", kg: 80 }, { date: "2026-05-01", kg: 81 }, { date: "bad", kg: 70 }, { date: "2026-05-02", kg: NaN }], { today: "2026-05-02" });
  ok(dup.count === 1 && dup.latest.kg === 81 && finite(dup), "duplicate dates (last wins), bad dates and weights ignored");
  ok(T.compute([{ date: "2026-05-10", kg: 80 }], { today: "2026-05-01" }).days.length === 1, "a weigh-in dated after 'today' doesn't break anything");
  const few = synth(5).weighins.slice(0, 6), fr = T.compute(few, { today: few[5].date });
  ok(!fr.rateReady && fr.weighinsToRate === 1, "weekly rate unlocks at 7 weigh-ins over 10+ days");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
