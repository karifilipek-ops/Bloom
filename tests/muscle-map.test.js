// Tests for the Muscle Map rules, storage and region data. Run: node tests/muscle-map.test.js   (no installs needed)
"use strict";
const E = require("../assets/js/muscle-map/engine.js");
const S = require("../assets/js/muscle-map/store.js");
const R = require("../assets/js/muscle-map/regions.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
const tok = (s) => ({ roundId: s.roundId, i: s.i });
const wrongFor = (id) => E.MUSCLES.find((m) => m.id !== id).id;

console.log("1. Content and scopes");
{
  const ids = E.MUSCLES.map((m) => m.id);
  ok(ids.length === 12 && new Set(ids).size === 12, "12 unique ids");
  ok(E.SCOPES.full.length === 12 && E.SCOPES.upper.length === 8 && E.SCOPES.lower.length === 4, "Full 12, Upper 8, Lower 4");
  ok(E.SCOPES.upper.concat(E.SCOPES.lower).sort().join() === ids.slice().sort().join(), "Upper + Lower = Full, no overlap");
  ok(E.MUSCLES.every((m) => m.acceptEitherSide && m.sourceUrl.startsWith("https://openstax.org/") && (m.view === "front" || m.view === "back")), "every item: either side, OpenStax source, front/back view");
}

console.log("2. Region data: every id on both models in its canonical view");
for (const model of ["male", "female"]) for (const view of ["front", "back"]) {
  const regions = R[model + "-" + view];
  const want = E.MUSCLES.filter((m) => m.view === view).map((m) => m.id).sort();
  ok(Object.keys(regions).sort().join() === want.join(), `${model} ${view}: exactly ${want.join(", ")}`);
  ok(Object.values(regions).every((ds) => ds.length >= 1 && ds.every((d) => /^M[\d. ]+( C[\d. -]+)+ Z$/.test(d))), `${model} ${view}: closed curve paths`);
  const bilateral = Object.entries(regions).filter(([id, ds]) => ds.length === 2).map(([id]) => id);
  ok(bilateral.length === 5, `${model} ${view}: 5 bilateral muscles with two shapes, one central (${bilateral.join(", ")})`);
}

console.log("3. Rounds: shuffle, each target once, canonical view");
{
  for (const scope of ["full", "upper", "lower"]) {
    const s = E.newRound({ mode: "learn", scope });
    const ids = s.questions.map((q) => q.id);
    ok(ids.length === E.SCOPES[scope].length && new Set(ids).size === ids.length && ids.every((id) => E.SCOPES[scope].includes(id)), `${scope}: ${ids.length} questions, each once`);
    ok(s.view === E.BY_ID[ids[0]].view && s.phase === "answering" && s.i === 0, `${scope}: opens on the first target's own view`);
  }
  const a = E.newRound({ mode: "learn", scope: "full" }), b = E.newRound({ mode: "learn", scope: "full" });
  ok(a.roundId !== b.roundId, "every round has its own id");
  let r = 0; const seq = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.05, 0.95];
  const fixed = E.shuffle(E.SCOPES.full, () => seq[r++ % seq.length]);
  ok(fixed.length === 12 && new Set(fixed).size === 12 && fixed.join() !== E.SCOPES.full.join(), "Fisher-Yates: same items, new order");
  const orders = new Set(); for (let k = 0; k < 40; k++) orders.add(E.newRound({ mode: "learn", scope: "lower" }).questions.map((q) => q.id).join());
  ok(orders.size > 5, `shuffles vary (${orders.size} different orders in 40 lower-body rounds)`);
}

console.log("4. Learn: first wrong retries, second wrong reveals, Show me reveals");
{
  let s = E.newRound({ mode: "learn", scope: "full" }), q = E.current(s);
  let r = E.answer(s, tok(s), q.id);
  ok(r.event.type === "first" && r.state.phase === "feedback" && r.state.questions[0].outcome === "first", "right first time: first-try credit");
  s = E.newRound({ mode: "learn", scope: "full" }); q = E.current(s);
  r = E.answer(s, tok(s), wrongFor(q.id));
  ok(r.event.type === "retry" && r.state.phase === "answering" && r.state.questions[0].outcome === null && r.state.questions[0].wrong === 1, "first wrong: still answering, not revealed");
  const r2 = E.answer(r.state, tok(r.state), q.id);
  ok(r2.event.type === "second" && r2.state.questions[0].outcome === "second", "right on the second try: resolved, no first-try credit");
  const r3 = E.answer(r.state, tok(r.state), wrongFor(q.id));
  ok(r3.event.type === "revealed" && r3.state.phase === "feedback" && r3.state.questions[0].outcome === "assisted" && r3.state.view === E.BY_ID[q.id].view, "second wrong: revealed as assisted, back on the target's view");
  s = E.newRound({ mode: "learn", scope: "full" });
  const sm = E.showMe(s, tok(s));
  ok(sm.event.type === "shown" && sm.state.questions[0].outcome === "assisted" && sm.state.phase === "feedback", "Show me: revealed as assisted");
  ok(s.questions[0].outcome === null && s.phase === "answering", "transitions never change the old state");
}

console.log("5. Challenge: one response, no Show me, real denominator");
{
  let s = E.newRound({ mode: "challenge", scope: "upper" }), q = E.current(s);
  let r = E.answer(s, tok(s), wrongFor(q.id));
  ok(r.event.type === "missed" && r.state.phase === "feedback" && r.state.questions[0].outcome === "missed", "wrong: resolved straight away and revealed");
  ok(E.answer(r.state, tok(r.state), q.id).event === null, "no second response");
  ok(E.showMe(s, tok(s)).event === null, "no Show me");
  // play a whole round: get every other one right
  s = E.newRound({ mode: "challenge", scope: "upper" });
  for (let k = 0; k < 8; k++) { const c = E.current(s).id; s = E.answer(s, tok(s), k % 2 ? c : wrongFor(c)).state; s = E.next(s, tok(s)); }
  const sum = E.summary(s);
  ok(s.phase === "results" && sum.total === 8 && sum.correct === 4 && sum.misses.length === 4, "results: 4 / 8 correct, 4 misses");
}

console.log("6. Next, pause, stale input");
{
  let s = E.newRound({ mode: "learn", scope: "lower" });
  const t0 = tok(s);
  ok(E.next(s, t0) === s, "Next does nothing before an answer");
  s = E.answer(s, t0, E.current(s).id).state;
  const after = E.next(s, t0);
  ok(after.i === 1 && after.phase === "answering" && after.view === E.BY_ID[after.questions[1].id].view, "Next: next question, on its own view");
  ok(E.next(after, t0) === after, "a repeated Next (old token) is ignored");
  ok(E.answer(after, t0, after.questions[1].id).event === null, "an answer for the previous question is ignored");
  const other = E.newRound({ mode: "learn", scope: "lower" });
  ok(E.answer(after, tok(other), after.questions[1].id).event === null, "an answer from another round is ignored");
  const p = E.pause(after);
  ok(p.phase === "paused" && E.answer(p, tok(p), p.questions[1].id).event === null, "paused: answers are ignored");
  const back = E.resume(E.setView(p, "front"));
  ok(back.phase === "answering" && back.i === 1 && back.view === "front" && back.questions[0].outcome === "first", "resume keeps the question, score and chosen view");
  ok(E.answer(s, t0, "not-a-muscle").event === null, "unknown ids are ignored");
}

console.log("7. Review misses");
{
  let s = E.newRound({ mode: "learn", scope: "full" });
  for (let k = 0; k < 12; k++) {
    const c = E.current(s).id;
    if (k < 3) s = E.showMe(s, tok(s)).state;
    else if (k < 5) { s = E.answer(s, tok(s), wrongFor(c)).state; s = E.answer(s, tok(s), c).state; }
    else s = E.answer(s, tok(s), c).state;
    s = E.next(s, tok(s));
  }
  const sum = E.summary(s);
  ok(sum.firstTry === 7 && sum.secondTry === 2 && sum.assisted === 3 && sum.explored === 12, "7 first try, 2 second try, 3 shown, 12 explored");
  const rv = E.newRound({ mode: "challenge", scope: "full", ids: sum.misses.concat(sum.misses) });
  ok(rv.review && rv.mode === "learn" && rv.questions.length === 5 && new Set(rv.questions.map((q) => q.id)).size === 5, "review: each miss once, untimed Learn");
  ok(E.summary(s).firstTry === 7, "original results unchanged");
}

console.log("8. Timer");
{
  let t = 0; const clock = () => t;
  const tm = E.timer(clock);
  tm.start(); t = 1234.4; tm.stop();
  t = 5000; tm.stop();                              // stopping twice adds nothing
  t = 9000; tm.start(); t = 9500.6; tm.stop();
  ok(tm.ms() === 1735 && Number.isInteger(tm.ms()), "sums only the running periods, whole ms (" + tm.ms() + ")");
  ok(E.formatTime(34812) === "00:34.8" && E.formatTime(61000) === "01:01.0", "format 00:34.8");
}

console.log("9. Storage");
{
  const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, _m: m }; };
  let st = mem(), s = S.create(st);
  ok(JSON.stringify(s.prefs()) === JSON.stringify({ mode: "learn", scope: "full", inputMode: "map", model: "male" }), "defaults: Learn, Full body, map, Male");
  s.setPref("model", "female"); s.setPref("model", "robot");
  ok(S.create(st).prefs().model === "female", "saved model comes back; bad values ignored");
  const sum = { mode: "challenge", review: false, scope: "lower", total: 4, correct: 4, roundId: "x1", inputBucket: "map" };
  const f = s.finish(sum, 21000.4);
  ok(f && f.record.bestCorrect === 4 && f.record.fastestPerfectMs === 21000 && f.record.completedRuns === 1, "perfect lower round: best 4, time 21000 ms");
  ok(s.finish(sum, 5000) === null && s.record("lower", "map").completedRuns === 1, "the same round saves only once");
  s.finish({ ...sum, roundId: "x2", correct: 3 }, 9000);
  ok(s.record("lower", "map").bestCorrect === 4 && s.record("lower", "map").fastestPerfectMs === 21000, "a worse run keeps the best");
  s.finish({ ...sum, roundId: "x3", inputBucket: "locations", correct: 2 }, 9000);
  ok(s.record("lower", "locations").bestCorrect === 2 && s.record("lower", "map").bestCorrect === 4, "map and location records kept apart");
  ok(s.finish({ ...sum, roundId: "x4", review: true }, 1) === null && s.finish({ ...sum, roundId: "x5", mode: "learn" }, 1) === null, "review and Learn rounds write no records");
  ok(s.finish({ ...sum, roundId: "x6", total: 3, correct: 3 }, 1) === null, "a round that isn't the full scope writes nothing");
  st._m[S.KEY] = "{not json"; ok(S.create(st).prefs().mode === "learn", "corrupt storage: defaults, no crash");
  st._m[S.KEY] = JSON.stringify({ version: 1, preferences: { mode: "challenge" }, records: { "full:map": { bestCorrect: 99, fastestPerfectMs: 5, completedRuns: 1 }, "hack:map": {} } });
  const c = S.create(st);
  ok(c.prefs().mode === "challenge" && c.record("full", "map") === null, "impossible records and unknown keys dropped");
  const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() {} };
  const b = S.create(blocked);
  b.setPref("scope", "upper");
  ok(!b.works() && b.prefs().scope === "upper", "blocked storage: still works for the session");
  const full = mem(); const fs = S.create(full); full.setItem = () => { throw new Error("QuotaExceeded"); };
  fs.setPref("mode", "challenge");
  ok(fs.prefs().mode === "challenge" && !fs.works(), "full storage: keeps going in memory");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
