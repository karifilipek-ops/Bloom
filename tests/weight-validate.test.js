// Tests for assets/js/weight-validate.js (the one weight rule) and the copy of its bounds that auth.js keeps for pages
// without it. Run: node tests/weight-validate.test.js   (no installs needed)
"use strict";
const fs = require("fs"), path = require("path");
const V = require("../assets/js/weight-validate.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }

console.log("1. validWeight: per-unit bounds on the rounded value");
{
  const lb = [[44.0, true], [43.9, false], [43.96, true], [1499.9, true], [1499.94, true], [1499.96, false], [1500, false], [0.04, false], [180, true]];
  lb.forEach(([v, want]) => ok(V.validWeight(v, "lb") === want, `lb ${v} -> ${want}`));
  const kg = [[20, true], [19.9, false], [19.96, true], [700, true], [700.04, true], [700.1, false], [0.04, false], [80.5, true]];
  kg.forEach(([v, want]) => ok(V.validWeight(v, "kg") === want, `kg ${v} -> ${want}`));
  ok([["st", 180], ["", 180], [undefined, 180]].every(([u, v]) => V.validWeight(v, u) === false), "any other unit: false");
  ok([NaN, Infinity, -1, "180", null, undefined].every((v) => V.validWeight(v, "lb") === false), "non-numbers, NaN, Infinity and negatives: false");
  ok(V.round1(1499.96) === 1500 && V.round1(80.44) === 80.4, "round1 rounds to one decimal");
}

console.log("2. parseWeight: one decimal mark, dot or comma");
{
  const good = [["80,5", 80.5], ["80.5", 80.5], [" 80,5 ", 80.5], ["80", 80], ["1499.9", 1499.9], [".5", 0.5]];
  good.forEach(([s, want]) => ok(V.parseWeight(s) === want, `'${s}' -> ${want}`));
  const bad = ["", "abc", "80,5,1", "1.234,5", "1,234.5", "80 kg", "-80", "8 0", null, undefined];
  ok(bad.every((s) => Number.isNaN(V.parseWeight(s))), "'', letters, two marks, both marks, units, signs and spaces -> NaN");
}

console.log("3. auth.js keeps the same bounds inline (pages without weight-validate.js)");
{
  const src = fs.readFileSync(path.join(__dirname, "../assets/js/auth.js"), "utf8");
  const marker = "/* weight bounds: keep equal to weight-validate.js */";
  const at = src.indexOf(marker);
  ok(at >= 0 && src.indexOf(marker, at + 1) < 0, "auth.js has the bounds marker exactly once");
  const block = src.slice(at, at + 400);
  const lb = /unit === "lb"\) return r >= ([\d.]+) && r <= ([\d.]+);/.exec(block), kg = /unit === "kg"\) return r >= ([\d.]+) && r <= ([\d.]+);/.exec(block);
  ok(!!lb && !!kg, "the lb and kg bounds follow the marker");
  const inline = lb && kg ? { lb: { min: +lb[1], max: +lb[2] }, kg: { min: +kg[1], max: +kg[2] } } : null;
  ok(JSON.stringify(inline) === JSON.stringify(V.BOUNDS), `auth.js bounds ${JSON.stringify(inline)} equal BMWeightValidate.BOUNDS ${JSON.stringify(V.BOUNDS)}`);
  ok(/Math\.round\(w \* 10\) \/ 10/.test(src.slice(at - 300, at)), "auth.js rounds to one decimal before checking, like validWeight");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
