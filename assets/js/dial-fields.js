/* Bodymath: which ruler each calculator question gets (dial.js is the ruler itself): its range, its marks and how its number reads.
   Each takes the page's own hidden boxes, which keep holding the answer. "eg" is the number it opens on, dim, until the visitor makes it theirs
   (egF: a woman's, because a tap accepts it and a man's wrist would be a wrong answer). */
(function (global) {
  "use strict";
  var Dial = global.Dial || require("./dial.js");
  function num(box) { return box.value.trim() === "" ? NaN : parseFloat(box.value); }
  function metric(units) { return units() === "metric"; }

  // the states, by unit: also what tools/dial/draw.js puts in the pages' HTML
  function feet(n) { var f = Math.floor(n / 12 + 1e-9), i = Number((n - f * 12).toFixed(2)); return [f, i]; }
  var KINDS = {
    set: { lb: { unit: "lb", step: 5, min: 5, max: 1000, eg: 225 }, kg: { unit: "kg", step: 2.5, min: 2.5, max: 455, eg: 100 }, both: { maxReps: 10 } },
    height: {
      lb: { unit: "", step: 1, min: 48, max: 90, eg: 69, egF: 64, major: 6, fixed: true,
        shown: function (n) { var h = feet(n); return h[0] + "'" + Dial.format(h[1]) + '"'; }, centre: "5'9\"",
        label: function (n) { var h = feet(n); return h[0] + "'" + h[1] + '"'; }, say: function (n) { var h = feet(n); return h[0] + "'" + Dial.format(h[1]) + '"'; } },
      kg: { unit: "cm", step: 1, min: 122, max: 228, eg: 175, egF: 163 }, both: { name: "Height", what: "height" }
    },
    wrist: { lb: { unit: "in", step: 0.1, min: 4.5, max: 9.5, eg: 7, egF: 6, whole: 1, keep: "7.0" }, kg: { unit: "cm", step: 0.1, min: 11.5, max: 24, eg: 18, egF: 15, whole: 2, keep: "18.0" }, both: { name: "Wrist", what: "wrist" } },
    ankle: { lb: { unit: "in", step: 0.1, min: 6, max: 13, eg: 8.8, egF: 8.3, whole: 1, keep: "8.8" }, kg: { unit: "cm", step: 0.1, min: 15.5, max: 33, eg: 22, egF: 21, whole: 2, keep: "22.0" }, both: { name: "Ankle", what: "ankle" } },
    fat: { lb: { unit: "%", mark: 0.62, step: 1, min: 5, max: 40, eg: 10, egF: 20, whole: 2, say: function (n) { return Dial.format(n) + "%"; } }, both: { name: "Target body fat at your peak", what: "target body fat" } },
    // bodyweight with the age under it, in one panel like a weight and its reps
    about: { lb: { unit: "lb", step: 1, min: 66, max: 660, eg: 180, egF: 150 }, kg: { unit: "kg", step: 1, min: 30, max: 300, eg: 82, egF: 68 },
      both: { name: "Bodyweight", what: "bodyweight", group: "Bodyweight and age", row: { name: "Age", what: "age", word: "years old" }, minReps: 15, maxReps: 90, reps: 30, repsSet: false } },
    // four answers, not a number: the same ruler with a stop for each
    years: { lb: { unit: "", step: 1, min: 0, max: 3, eg: 1, major: 1, fine: 5, pitch: 84, fixed: true, words: ["Under 1 year", "1–2 years", "2–3 years", "3+ years"],
      label: function (n) { return ["Under 1", "1–2", "2–3", "3+"][n]; }, say: function (n) { return KINDS.years.lb.words[n]; } }, both: { name: "Years of proper training", what: "years of training" } }
  };
  function state(kind, inMetric, value, woman) {
    var k = KINDS[kind], s = Object.assign({}, k.both, inMetric && k.kg || k.lb), theirs = value === 0 || value > 0;
    s.weight = theirs ? value : woman && s.egF || s.eg; s.weightSet = theirs; return s;
  }

  // a weight and its reps. reps: the group of buttons 1 to 10
  function set(host, box, reps, units) {
    return Dial.attach(host, {
      boxes: [box, reps],
      now: function () { var w = num(box), s = state("set", metric(units), w > 0 ? w : NaN), r = +reps.dataset.value; s.reps = r || 5; s.repsSet = r > 0; return s; },
      put: function (s) { pick(reps, s.repsSet ? s.reps : ""); Dial.tell(box, s.weightSet ? Dial.format(s.weight) : ""); }
    });
  }
  function pick(group, v) {
    if (v === "" && group.dataset.value) { group.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", "false"); }); group.dataset.value = ""; group.dispatchEvent(new Event("input", { bubbles: true })); return; }
    var b = group.querySelector('[data-value="' + v + '"]'); if (b && group.dataset.value !== String(v)) b.click();
  }
  function one(host, kind, box, units, extra, woman) {
    return Dial.attach(host, {
      boxes: [box], now: function () { return Object.assign(state(kind, units && metric(units), num(box), woman && woman()), extra && extra()); },
      put: function (s) { Dial.tell(box, s.weightSet ? Dial.format(s.weight) : ""); }
    });
  }
  function height(host, ft, inch, cm, units, woman) {
    return Dial.attach(host, {
      boxes: [ft, inch, cm], now: function () { return state("height", metric(units), metric(units) ? num(cm) : num(ft) * 12 + num(inch), woman()); },
      put: function (s) {
        if (metric(units)) return Dial.tell(cm, s.weightSet ? Dial.format(s.weight) : "");
        var h = feet(s.weight); ft.value = h[0]; Dial.tell(inch, Dial.format(h[1])); Dial.tell(ft, h[0]);
      }
    });
  }
  function years(host, group) {
    return Dial.attach(host, { boxes: [group], now: function () { return state("years", false, group.dataset.value ? +group.dataset.value : NaN); }, put: function (s) { pick(group, s.weight); } });
  }

  function about(host, box, years, units, woman) {
    function now() { var s = state("about", metric(units), num(box), woman()), a = num(years); if (a > 0) { s.reps = a; s.repsSet = true; } return s; }
    return Dial.attach(host, {
      boxes: [box, years], now: now,
      put: function (s, part) { if (part === "reps") Dial.tell(years, s.repsSet ? s.reps : ""); else Dial.tell(box, s.weightSet ? Dial.format(s.weight) : ""); },
      wrong: function () { var s = now(); return (s.weightSet && s.weight >= s.min && s.weight <= s.max ? "" : "weight ") + (s.repsSet ? "" : "reps"); }
    });
  }

  var api = { state: state, set: set, height: height, length: function (host, box, units, kind, woman) { return one(host, kind, box, units, null, woman); }, fat: function (host, box, woman) { return one(host, "fat", box, null, function () { return { min: woman() ? 8 : 5 }; }, woman); }, years: years, about: about };
  global.DialFields = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);
