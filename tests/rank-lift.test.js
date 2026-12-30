// The weight ruler and rep stepper's arithmetic (assets/js/rank-lift.js): steps, snapping, flicks and what gets drawn. Run: node tests/rank-lift.test.js
"use strict";
const assert = require("assert"), L = require("../assets/js/rank-lift.js"), T = require("../assets/js/rank-tests.js");
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const lb = { weight: 225, step: 5, min: 10, max: 785 }, kg = { weight: 101.25, step: 2.5, min: 2.5, max: 355 };
eq([101.4, 102.4, 0, 999].map((v) => L.snap(v, kg)), [102.5, 102.5, 2.5, 355], "the nearest mark, inside the range");
eq([L.adjacent(101.25, 1, kg), L.adjacent(101.25, -1, kg), L.adjacent(102.5, 1, kg)], [102.5, 100, 105], "from between two marks, to the next one");
eq([L.adjacent(785, 1, lb), L.adjacent(10, -1, lb)], [785, 10], "never past an end");
eq([L.snap(9999, { ...lb, weight: 800 }), L.adjacent(800, -1, { ...lb, weight: 800 })], [800, 795], "a weight typed from past the end stays reachable");
eq([0, 1, 5.4, 12, 40].map(L.wholeReps), [1, 1, 5, 12, 12], "1 to 12 whole reps");
eq([225, 102.5, 101.25].map(L.format), ["225", "102.5", "101.25"], "a weight as it was entered");
eq(L.target({ start: 225, dx: -64, tapX: null, velocity: 0 }, lb), 245, "dragged left 4 marks");
eq(L.target({ start: 225, dx: 64, tapX: null, velocity: 0 }, lb), 205, "and right");
eq(L.target({ start: 225, dx: 0, tapX: 200 + 32, velocity: 0 }, lb), 235, "a tap 2 marks along");
eq(L.target({ start: 225, dx: -16, tapX: null, velocity: 0.2 }, lb), 230, "a slow let-go doesn't coast");
const far = L.target({ start: 225, dx: -60, tapX: null, velocity: -2.5 }, lb); n++; assert(far > 245 && far <= 345, "a flick does, a little: " + far);
// what is under the finger, how long a let-go takes, and where every digit stands
eq([L.under(227.7, lb), L.under(227.9, lb), L.under(222.3, lb), L.under(222.1, lb)], [225, 230, 225, 220], "a number holds for a hair past halfway, both ways");
eq([L.under(101.4, kg), L.under(785, lb), L.under(10, lb)], [102.5, 785, 10], "an odd weight lets go at once, and the ends are reached");
eq([[195, 200], [200, 205], [205, 200], [200, 195], [190, 215], [215, 190]].map(([a, b]) => L.numbered(a, b, lb)), [true, false, true, false, true, true], "a numbered mark, reached or passed");
eq([L.coast(100, 100, 0, lb), L.coast(101, 100, -0.2, lb), L.coast(101, 100, -1, lb)], [130, 130, 130], "let go slowly, or against the nearest mark: the short snap");
const time = L.coast(225, 225 + 85, -2, lb); n++; assert(time > 300 && time <= 380 && Math.abs(3 * 85 / 5 * 16 / time - 2) < 0.2, "a flick sets off at the finger's speed: " + time);
eq([L.places(95, lb), L.places(100, lb), L.places(105, kg), L.places(102.5, kg), L.places(101.25, kg), L.places(1000, lb), L.places("9", lb), L.places("102.", kg)], [" 95", "100", "105.0", "102.5", "101.25", "1000", "  9", "102.0"], "a place for every digit");
// a body weight on the same ruler: tenths, a tap is one step, and a flick's reach grows with the square of its speed
const bw = { body: true, weight: 205.6, step: 0.1, min: 44, max: 1499.9 }, goes = (o) => +(L.target(Object.assign({ start: 205.6, dx: 0, tapX: null, velocity: 0 }, o), bw) - 205.6).toFixed(6);
eq([goes({ dx: -20 }), goes({ dx: 30 }), goes({ dx: -4 }), goes({ dx: -20, velocity: -0.3 })], [0.2, -0.3, 0, 0.2], "10 of the drawing's units a tenth, and a slow let-go doesn't coast");
eq([goes({ tapX: 205 }), goes({ tapX: 230 }), goes({ tapX: 390 }), goes({ tapX: 20 })], [0, 0.1, 0.1, -0.1], "a tap on the marker is this one; anywhere to a side, one step");
const reach = [0.5, 1, 2, 9].map((v) => goes({ velocity: -v })); n++; assert(reach[0] < 0.5 && reach[1] > 1 && reach[1] < 2 && reach[2] > 4.5 && reach[2] < 6.5 && reach[3] > 10 && reach[3] < 15, "gentle stays close, hard goes 10 lb and more, and there is a most: " + reach);
eq([L.adjacent(1499.9, 1, bw), L.adjacent(44, -1, bw), L.target({ start: 45, dx: 900, tapX: null, velocity: 3 }, { ...bw, weight: 45 })], [1499.9, 44, 44], "never past what can be saved");
eq([L.numbered(205.9, 206, bw), L.numbered(205.4, 205.5, bw), L.numbered(206, 205.9, bw), L.numbered(206.1, 206, bw)], [true, false, false, true], "whole numbers are the stronger tick");
let drift = 205.6; for (let i = 0; i < 500; i++) drift = L.adjacent(drift, 1, { ...bw, weight: drift }); eq(drift, 255.6, "500 steps of a tenth add up to exactly 50");
const H = require("../assets/js/haptics.js"), feel = (gap, count, five) => Array.from({ length: count }, (_, i) => H.allow(i % 5 === five, 1e6 * (100 - gap) + i * gap)).filter(Boolean).length;
eq([feel(60, 20, 0), feel(10, 100, 0), feel(4, 100, 0)], [20, 20, 10], "a tick a mark; faster than that, the numbered ones, and never closer than 40ms");
// both ends of the ruler are marks the ranking has: the lightest it takes, and the record the What If slider stops at
for (const id of ["bench_press", "squat", "deadlift"]) for (const sex of ["m", "f"]) for (const unit of ["lb", "kg"]) {
  const [lo, hi] = T.loads((T.TESTS || T.list).find((t) => t.id === id), sex, unit), step = unit === "kg" ? 2.5 : 5;
  eq([lo % step, hi % step], [0, 0], id + sex + unit); n++; assert(hi > lo && hi < (unit === "kg" ? 600 : 1300), id + ": a human record, " + hi);
}
console.log("rank-lift: " + n + " passed, 0 failed");
