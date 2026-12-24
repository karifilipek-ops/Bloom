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

console.log("4. Gaps up to today: the trend holds, the pace goes stale");
const series = (start, n, lbAt) => Array.from({ length: n }, (_, i) => ({ date: T.dateStr(T.dayNum(start) + i), kg: lbAt(i) * LB }));
{
  const ws = series("2026-01-01", 30, (i) => 210 - 2.1 * i / 7), lastN = T.dayNum("2026-01-30");
  const atLast = T.compute(ws, { today: "2026-01-30" }), g = T.compute(ws, { today: T.dateStr(lastN + 60) });
  const lastReal = g.days.filter((d) => !d.held).pop();
  const held = g.days.slice(30);
  ok(Math.abs(g.trend - lastReal.filtered) < 0.01 * LB && Math.abs(g.trend - atLast.trend) < 1e-9,
    `60-day gap: the trend holds the last real estimate (${(g.trend / LB).toFixed(2)} lb, was ${(atLast.trend / LB).toFixed(2)})`);
  ok(g.daysSince === 60 && g.stale === true && g.weeklyRate === null && g.rateStale === true && g.lastDate === "2026-01-30",
    `60-day gap: daysSince ${g.daysSince}, stale ${g.stale}, weeklyRate ${g.weeklyRate}, rateStale ${g.rateStale}, lastDate ${g.lastDate}`);
  ok(held.length === 60 && held.every((d) => d.held === true && d.weighin === null) && g.days.slice(0, 30).every((d) => d.held === false),
    "60-day gap: every day after the last weigh-in is held (weighin null), every real day is not");
  ok(finite(g) && held.every((d) => [d.filtered, d.smoothed, d.rate, d.filteredRate, d.variance].every(Number.isFinite)),
    "60-day gap: every held day carries finite filtered, smoothed, rate, filteredRate and variance");
  ok(held.every((d) => d.filtered === lastReal.filtered && d.smoothed === lastReal.filtered), "60-day gap: held days show the level, not a slide at the old rate");
  ok(Math.abs(g.change.d7 - (lastReal.filtered - g.days[29 - 7].smoothed)) < 1e-12, "change over 7 days is measured from the last real day");
  const short = T.compute(ws, { today: T.dateStr(lastN + 3) });
  ok(short.daysSince === 3 && short.stale === false && short.rateStale === false && Number.isFinite(short.weeklyRate) && short.weeklyRate < 0,
    `3-day gap: not stale, pace still shown (${(short.weeklyRate / LB).toFixed(2)} lb/wk)`);
  const edge = T.compute(ws, { today: T.dateStr(lastN + T.PARAMS.STALE_DAYS) }), over = T.compute(ws, { today: T.dateStr(lastN + T.PARAMS.STALE_DAYS + 1) });
  ok(T.PARAMS.STALE_DAYS === 14 && !edge.stale && over.stale, "stale after more than 14 days (STALE_DAYS = 14)");
  ok(atLast.daysSince === 0 && atLast.stale === false && atLast.days.every((d) => d.held === false), "weighed in today: daysSince 0, nothing held");
}

console.log("5. Impossible calendar dates");
{
  const bad = ["2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-02-29", "2026-12-32", "2026-1-01", "", null, undefined, 20260101];
  ok(bad.every((s) => Number.isNaN(T.dayNum(s))), "dayNum is NaN for 2026-02-30, 2026-04-31, 2026-13-01, 2026-00-10, 2026-02-29, 2026-12-32 and non-strings");
  ok(Number.isFinite(T.dayNum("2024-02-29")) && Number.isFinite(T.dayNum("2026-12-31")) && T.dateStr(T.dayNum("2024-02-29")) === "2024-02-29", "dayNum is finite for 2024-02-29 (leap year) and 2026-12-31");
  ok(typeof T.validDate === "function" && bad.every((s) => T.validDate(s) === false) && T.validDate("2024-02-29") && T.validDate("2026-01-01"), "validDate is exported and agrees with dayNum");
  const r = T.compute([{ date: "2026-04-29", kg: 80 }, { date: "2026-04-30", kg: 80.2 }, { date: "2026-04-31", kg: 95 }, { date: "2026-02-30", kg: 95 }], { today: "2026-05-01" });
  ok(r.count === 2 && r.latest.date === "2026-04-30" && finite(r) && !r.days.some((d) => d.weighin === 95 || d.weighin === 95 * 1), "compute ignores impossible dates (count 2, nothing filed on 05-01 or 03-02)");
}

console.log("6. Outliers (Huber damping after a 5 weigh-in warm-up)");
const flat = (n, lb, start = "2026-03-01") => series(start, n, () => lb);
{
  ok(T.PARAMS.HUBER_K === 3 && T.PARAMS.HUBER_WARMUP === 5, "HUBER_K = 3, HUBER_WARMUP = 5");
  // The audit's case: 30 days flat at 200 lb, one 220 lb weigh-in on day 20 (index 20); compare what the person sees on
  // the last day against the same run without the spike (undamped: +1.25 lb trend, +0.23 lb/wk rate).
  const base = flat(30, 200), spiked = base.map((w, i) => i === 20 ? { date: w.date, kg: 220 * LB } : w);
  const a = T.compute(base, { today: base[29].date }), s = T.compute(spiked, { today: base[29].date });
  const dT = (s.trend - a.trend) / LB, dR = (s.weeklyRate - a.weeklyRate) / LB;
  ok(dT < 0.6 && dR < 0.15, `a +20 lb spike on day 20 of a flat 200 lb run moves the trend ${dT.toFixed(2)} lb (< 0.6) and the rate ${dR.toFixed(3)} lb/wk (< 0.15)`);
  const dDay = (s.days[20].filtered - a.days[20].filtered) / LB;
  ok(dDay < 1.0, `on the spike day itself the trend moves ${dDay.toFixed(2)} lb (undamped: 3.39)`);
  const step = series("2026-03-01", 50, (i) => (i < 30 ? 200 : 192)), st = T.compute(step, { today: step[49].date });
  const after14 = st.days[30 + 14].filtered / LB;
  ok(Math.abs(after14 - 192) < 1.0, `a sustained -8 lb step is tracked: ${after14.toFixed(2)} lb 14 days later (within 1.0 of 192)`);
  const kgTypo = base.map((w, i) => i === 20 ? { date: w.date, kg: 200 } : w), k = T.compute(kgTypo, { today: base[29].date });
  ok(Math.abs(k.days[20].filtered / LB - 200) < 2, `200 typed in kg by an lb user moves the trend ${(k.days[20].filtered / LB - 200).toFixed(2)} lb (within 2; undamped it jumps about 40 lb)`);
}

console.log("7. A first weigh-in typo: the warm-up keeps the old behaviour");
{
  const typo = [{ date: "2026-03-01", kg: 215 * LB }].concat(series("2026-03-02", 29, () => 200));
  const r = T.compute(typo, { today: typo[29].date });
  const saved = T.PARAMS.HUBER_K;
  T.PARAMS.HUBER_K = Infinity;
  const plain = T.compute(typo, { today: typo[29].date });
  T.PARAMS.HUBER_K = saved;
  ok(Math.abs(r.days[7].filtered / LB - 200) < 1.0, `first entry 215 then flat 200: the trend is within 1.0 lb of 200 by day 7 (${(r.days[7].filtered / LB).toFixed(2)})`);
  ok(Math.abs(r.trend - plain.trend) / LB < 0.05 && Math.abs((r.weeklyRate - plain.weeklyRate) * 1 / LB) < 0.02,
    `day 29 with damping matches the undamped run: trend ${(r.trend / LB).toFixed(2)} vs ${(plain.trend / LB).toFixed(2)}, rate ${(r.weeklyRate / LB).toFixed(2)} vs ${(plain.weeklyRate / LB).toFixed(2)} lb/wk`);
}

console.log("8. A weigh-in dated after today");
{
  const r = T.compute([{ date: "2026-05-01", kg: 80 }, { date: "2026-05-10", kg: 80.4 }], { today: "2026-05-04" });
  ok(r && finite(r) && r.daysSince === 0 && r.stale === false && r.days[r.days.length - 1].date === "2026-05-10" && r.lastDate === "2026-05-10" && !r.days.some((d) => d.held),
    "no NaN, daysSince 0, the last day is that date, nothing held");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
