// Builds where-do-you-rank/data/<metric>.json: how all the world's adults would score, by sex, by age and, for the
// barbell lifts, by body weight. Then the same among lifters or runners, for the tests that have such a crowd. No dependencies. Run: node tools/rank/build-data.mjs [test ...]
// The numbers and sources are in world-params.json and the maths is in world-model.mjs.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { group } from "./world-model.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, "../../where-do-you-rank/data");
const E = createRequire(import.meta.url)("../../assets/js/rank-engine.js"), T = createRequire(import.meta.url)("../../assets/js/rank-tests.js");
const crowd = (id) => T.BY_ID[id].crowd;
const P = JSON.parse(fs.readFileSync(path.join(here, "world-params.json"), "utf8"));
const AGES = [[18, null], [18, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, null]];
const sig = (x, n) => +x.toPrecision(n);

// The typical person in each weight class: the middle of the class, or a little past its open end.
function classes(sex) {
  const L = E.CLASS_LIMITS[sex];
  return [...L.map((top, i) => ({ name: "<=" + top + " kg", kg: i ? (L[i - 1] + top) / 2 : top * 0.92 })), { name: ">" + L.at(-1) + " kg", kg: L.at(-1) * 1.12 }];
}

// A smooth z(x) as 45 points and slopes. Past the last point it goes on in a straight line against log(x).
function knots(z, range) {
  const x = [], Z = [], M = [], zs = [];
  for (let k = -4.4; k <= 5.61; k += 0.25) zs.push(k);
  for (const want of zs) {
    let a = range[0] * 1e-3, b = range[1] * 20;
    for (let i = 0; i < 46; i++) { const c = Math.sqrt(a * b); if (z(c) < want) a = c; else b = c; }
    const at = sig(Math.sqrt(a * b), 9);
    if (x.length && at <= x.at(-1) * 1.0005) continue;      // more knots than the curve needs there
    const h = at * 1e-4, slope = (z(at + h) - z(at - h)) / (2 * h);
    x.push(at); Z.push(sig(z(at), 8)); M.push(sig(slope, 6));
  }
  return { knots: { x, z: Z, dzdx: M }, lower_tail: { lam: 0, s: M[0] }, upper_tail: { lam: 0, s: M.at(-1) } };
}
// The share above each whole number of reps, down to one in a billion.
function counts(g) {
  const more = [];
  for (let k = 0; k <= 1000; k++) { const s = g.above(k); more.push(sig(s, 7)); if (s < 1e-9) break; }
  return { model: { more, keep: sig(more.at(-1) / more.at(-2), 6) }, evidence: { lower_anchor: 0, upper_anchor: more.length - 1 } };
}

for (const [id, t] of Object.entries(P.tests)) {
  if (process.argv.length > 2 && !process.argv.includes(id)) continue;
  const references = [], protocols = [];
  for (const [variant, factor] of Object.entries(t.variants || { "": 1 })) {
    const protocol = id + (variant && "_" + variant);
    protocols.push({ protocol_id: protocol, user_instruction: variant ? t.do[variant] : t.do, invalid_if: t.no || "" });
    for (const among of crowd(id) ? ["", crowd(id)] : [""]) for (const sex of ["male", "female"]) {
      const add = (lo, hi, cls) => {
        const g = group(P, id, sex, { lo, hi: hi === null ? 200 : hi, kg: cls && cls.kg, factor, among });
        references.push({
          ref_id: [protocol, ...(among ? [among] : []), sex, cls ? cls.name.replace("<=", "to").replace(">", "over").replace(" kg", "") : lo + (hi === null ? "plus" : "-" + hi)].join("."),
          metric: id, protocol_id: protocol, group: { ...(among && { among }), sex, age_min: lo, age_max: hi, bodyweight_class: cls ? cls.name : null }, unit: t.unit,
          direction: t.faster ? "lower_better" : t.neutral ? "neutral" : "higher_better", default: lo === 18 && hi === null && !cls,
          kind: t.model === "reps" ? "count" : "continuous", resolution: t.step || (t.model === "reps" ? 1 : null), valid_range: t.limits ? t.limits[sex] : t.range,      // limits: what a visitor may enter, where that is not the range the maths runs over
          ...(t.model === "reps" ? counts(g) : knots(g.z, t.range))
        });
      };
      for (const [lo, hi] of AGES) add(lo, hi);
      if (t.model === "lift") for (const c of classes(sex)) add(18, null, c);
    }
  }
  const cite = (L) => [...L, "wpp"].map((s) => ({ source_id: s, title: P.sources[s].title, url: P.sources[s].url, attribution: P.sources[s].by })), sources = cite(t.sources), crowd_sources = t.crowd ? cite(t.crowd.sources) : undefined;      // a barbell lift has one model, so one list
  fs.writeFileSync(path.join(out, id + ".json"), JSON.stringify({ version: P.version, metric: id, protocols, sources, crowd_sources, references }) + "\n");
}
