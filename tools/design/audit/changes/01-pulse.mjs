// VO2-Max Calculator: the pulse boxes only take a 15-second count, so a normal resting pulse (60) scores as 240 bpm.
const PAGE = "vo2-max-calculator/index.html";
const box = (id, ph, max) => `<input type="number" id="${id}" inputmode="numeric" min="5" max="${max}" placeholder="e.g. ${ph}"><span class="u">beats / 15s</span></div>`;
const maths = (count) => [
  { file: PAGE, find: `var rhr = B.num("rhr") * 4, mhr`, put: `var rhr = pulse("rhr"), mhr` },
  { file: PAGE, find: `hr = B.num("w1-hr") * 4;`, put: `hr = pulse("w1-hr");` },
  { file: PAGE, find: `var shr = B.num("st-hr") * 4;`, put: `var shr = pulse("st-hr");` },
  { file: PAGE, find: `r6 = B.num("rhr") * 4;`, put: `r6 = pulse("rhr");` },
  { file: PAGE, find: `      function mins(idM, idS) {`, put: count + `\n      function mins(idM, idS) {` },
];
export default {
  id: "01", title: "A pulse you can type the way you know it",
  variants: {
    // A: one box that takes either. The two never overlap (nobody rests at 30 bpm or finishes a walk at 55), so the number says which it is.
    A: [
      { file: PAGE, find: box("rhr", 17, 40) + `\n          <div class="hint">Count your pulse for 15 seconds after sitting still for 5 minutes.</div>`,
        put: `<input type="number" id="rhr" inputmode="numeric" min="5" max="150" placeholder="e.g. 65" aria-describedby="rhr-h"><span class="u">bpm</span></div>\n          <div class="hint" id="rhr-h" aria-live="polite">From a watch, or count for 15 seconds and type that. Either works.</div>` },
      { file: PAGE, find: box("w1-hr", 30, 60), put: `<input type="number" id="w1-hr" inputmode="numeric" min="5" max="230" placeholder="e.g. 130" aria-describedby="w1-hr-h"><span class="u">bpm</span></div>\n          <div class="hint" id="w1-hr-h" aria-live="polite">From a watch, or count for 15 seconds and type that. Either works.</div>` },
      { file: PAGE, find: box("st-hr", 30, 60), put: `<input type="number" id="st-hr" inputmode="numeric" min="5" max="230" placeholder="e.g. 130" aria-describedby="st-hr-h"><span class="u">bpm</span></div>\n          <div class="hint" id="st-hr-h" aria-live="polite">From a watch, or count for 15 seconds and type that. Either works.</div>` },
      ...maths(`      // A pulse is typed as beats per minute or as a 15-second count. The two ranges don't overlap, so the number itself
      // says which one it is, and the line under the box says how it was read.
      var COUNT = { rhr: 30, "w1-hr": 55, "st-hr": 55 }, EITHER = document.getElementById("rhr-h").textContent;
      function pulse(id) { var v = B.num(id); return v > 0 && v <= COUNT[id] ? v * 4 : v; }
      Object.keys(COUNT).forEach(function (id) {
        var el = document.getElementById(id), hint = document.getElementById(id + "-h"), unit = el.parentNode.querySelector(".u");
        el.addEventListener("input", function () {
          var v = B.num(id), count = v >= 5 && v <= COUNT[id];
          unit.textContent = count ? "in 15 sec" : "bpm";
          hint.textContent = count ? v + " beats in 15 seconds = " + v * 4 + " bpm" : EITHER;
        });
      });
`),
    ],
    // B: the site's own unit switch, beside the label
    B: [
      ...[["rhr", "Resting heart rate", 17, 40, 65], ["w1-hr", "Heart rate at the finish", 30, 60, 130], ["st-hr", "Heart rate right after stepping", 30, 60, 130]].flatMap(([id, label, ph, max, bpm]) => [
        { file: PAGE, find: `          <label for="${id}">${label}</label>\n          <div class="unit-wrap">` + box(id, ph, max),
          put: `          <div class="unit-row"><label for="${id}">${label}</label><div class="seg seg-tab" data-name="pulse-${id}" role="group" aria-label="How you measured it"><button data-value="1" aria-pressed="true">bpm</button><button data-value="4">15-sec count</button></div></div>\n          <div class="unit-wrap"><input type="number" id="${id}" inputmode="numeric" min="5" max="230" placeholder="e.g. ${bpm}"><span class="u">bpm</span></div>` }]),
      { file: PAGE, find: `          <div class="hint">Count your pulse for 15 seconds after sitting still for 5 minutes.</div>`, put: `          <div class="hint">Take it after sitting still for 5 minutes.</div>` },
      ...maths(`      // A pulse in beats per minute, or counted for 15 seconds: the switch beside the label says which.
      var PULSE = {};
      [["rhr", "65", "16"], ["w1-hr", "130", "32"], ["st-hr", "130", "32"]].forEach(function (p) {
        var el = document.getElementById(p[0]), was = null;
        PULSE[p[0]] = B.seg("pulse-" + p[0], function (v) {
          el.parentNode.querySelector(".u").textContent = v === "4" ? "beats" : "bpm";
          el.placeholder = "e.g. " + (v === "4" ? p[2] : p[1]);
          if (was && was !== v && el.value) el.value = Math.round(v === "4" ? el.value / 4 : el.value * 4);
          was = v;
        });
      });
      function pulse(id) { return B.num(id) * PULSE[id](); }
`),
    ],
  },
};
