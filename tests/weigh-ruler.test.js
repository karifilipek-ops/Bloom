// The arithmetic of the ruler a weigh-in is logged on (assets/js/weigh-ruler.js): steps, taps, flicks. Run: node tests/weigh-ruler.test.js
"use strict";
const assert = require("assert"), L = require("../assets/js/weigh-ruler.js");
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
// tenths: a tap is one step, and a flick's reach grows with the square of its speed
const bw = { weight: 205.6, step: 0.1, min: 44, max: 1499.9 }, goes = (o) => +(L.target(Object.assign({ start: 205.6, dx: 0, tapX: null, velocity: 0 }, o), bw) - 205.6).toFixed(6);
eq([goes({ dx: -20 }), goes({ dx: 30 }), goes({ dx: -4 }), goes({ dx: -20, velocity: -0.3 })], [0.2, -0.3, 0, 0.2], "10 of the drawing's units a tenth, and a slow let-go doesn't coast");
eq([goes({ tapX: 205 }), goes({ tapX: 230 }), goes({ tapX: 390 }), goes({ tapX: 20 })], [0, 0.1, 0.1, -0.1], "a tap on the marker is this one; anywhere to a side, one step");
const reach = [0.5, 1, 2, 9].map((v) => goes({ velocity: -v })); n++; assert(reach[0] < 0.5 && reach[1] > 1 && reach[1] < 2 && reach[2] > 4.5 && reach[2] < 6.5 && reach[3] > 10 && reach[3] < 15, "gentle stays close, hard goes 10 lb and more, and there is a most: " + reach);
eq([L.adjacent(1499.9, 1, bw), L.adjacent(44, -1, bw), L.target({ start: 45, dx: 900, tapX: null, velocity: 3 }, { ...bw, weight: 45 })], [1499.9, 44, 44], "never past what can be saved");
eq([L.numbered(205.9, 206, bw), L.numbered(205.4, 205.5, bw), L.numbered(206, 205.9, bw), L.numbered(206.1, 206, bw)], [true, false, false, true], "whole numbers are the stronger tick");
let drift = 205.6; for (let i = 0; i < 500; i++) drift = L.adjacent(drift, 1, { ...bw, weight: drift }); eq(drift, 255.6, "500 steps of a tenth add up to exactly 50");
eq([L.places(95, bw), L.places(100.5, bw), L.places("9", bw)], [" 95.0", "100.5", "  9.0"], "a place for every digit");
console.log("weigh-ruler: " + n + " passed, 0 failed");
