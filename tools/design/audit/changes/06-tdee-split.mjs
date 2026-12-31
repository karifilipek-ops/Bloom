// Calorie Calculator, "Where your calories go": four near-grey swatches and a legend to decode.
const PAGE = "calorie-calculator-tdee/index.html";
const RAMP = { BMR: "#8c80dc", NEAT: "#bcb2f6", TEF: "#dedafb", EAT: "#4d5170" };     // Comet lip, Starlight, a light lavender, Dusk ink
const fig = [["#9d91be", "#242424", "BMR"], ["#e9e6f3", "#242424", "NEAT"], ["#e2e2e8", "#242424", "TEF"], ["#242424", "#fff", "EAT"]].flatMap(([bg, ink, k]) => [
  { file: PAGE, find: `<span class="tf-chip" style="background:${bg};color:${ink}">${k}</span>`, put: `<span class="tf-chip" style="background:${RAMP[k]};color:${k === "EAT" ? "#fff" : "#1d1b2e"}">${k}</span>` },
  { file: PAGE, find: `;background:${bg};color:${ink}"><b>${k}</b>`, put: `;background:${RAMP[k]};color:${k === "EAT" ? "#fff" : "#1d1b2e"}"><b>${k}</b>` },
  { file: PAGE, find: `<div class="part-top"><i style="background:${bg}"></i><span class="part-k">${k}</span>`, put: `<div class="part-top"><i style="background:${RAMP[k]}"></i><span class="part-k">${k}</span>` },
]);
const JS_COLORS = { file: PAGE, find: `[["BMR", bmr, "#9d91be", "#242424"], ["NEAT", neat, "#e9e6f3", "#242424"], ["TEF", tdee * TEF, "#e2e2e8", "#242424"], ["EAT", eat, "#242424", "#e9e6f3"]]`,
  put: `[["BMR", bmr, "${RAMP.BMR}", "#1d1b2e"], ["NEAT", neat, "${RAMP.NEAT}", "#1d1b2e"], ["TEF", tdee * TEF, "${RAMP.TEF}", "#1d1b2e"], ["EAT", eat, "${RAMP.EAT}", "#fff"]]` };
// the calories behind each share, rounded so the four add up to the total shown
const NAMES = { file: PAGE, find: `BMR: "Basal metabolic rate", NEAT: "Steps & daily movement"`, put: `BMR: "Body at rest", NEAT: "Steps & movement"` };
const CALS = { file: PAGE, find: `        parts.forEach(function (p) { p[1] = Math.round(p[1] / tdee * 100); });`,
  put: `        var cals = parts.map(function (p) { return Math.round(p[1]); });
        cals[2] = Math.round(tdee) - cals[0] - cals[1] - cals[3];
        parts.forEach(function (p) { p[1] = Math.round(p[1] / tdee * 100); });` };
const LEGEND_JS = `        document.getElementById("r-legend").innerHTML = parts.map(function (p) {
          return '<span><i style="background:' + p[2] + '"></i><strong style="font-weight:600">' + p[0] + " " + Math.round(p[1]) + "%</strong> · " + NAMES[p[0]] + "</span>";
        }).join("");`;
const STACK_JS = `        document.getElementById("r-stack").innerHTML = parts.filter(function (p) { return p[1] > 0.05; }).map(function (p) {
          return '<div style="flex:' + p[1] + ' 1 0;min-width:max-content;padding:0 6px;background:' + p[2] + ';color:' + p[3] + '" title="' + p[0] + ': ' + Math.round(p[1]) + '%">' +
            Math.round(p[1]) + "%</div>";
        }).join("");
`;
export default {
  id: "06", title: "Where your calories go, without the decoding",
  variants: {
    A: [JS_COLORS, CALS, NAMES, ...fig,
      { file: PAGE, find: `        <div class="stack" id="r-stack"></div>\n        <div class="legend" id="r-legend" style="flex-direction:column;align-items:flex-start"></div>`, put: `        <ul class="cal-rows" id="r-split"></ul>` },
      { file: PAGE, find: STACK_JS, put: "" },
      { file: PAGE, find: LEGEND_JS, put: `        document.getElementById("r-split").innerHTML = parts.map(function (p, i) {
          return '<li><span class="cr-n">' + NAMES[p[0]] + ' <small>' + p[0] + '</small></span><span class="cr-v v">' + B.fmt(cals[i]) + ' cal</span><span class="cr-p v">' + p[1] +
            '%</span><span class="cr-bar" aria-hidden="true"><i style="width:' + p[1] + '%"></i></span></li>';
        }).join("");` },
      { file: "assets/css/day.css", append: `/* TDEE, "Where your calories go": a row each, biggest first, with the calories and the share beside the name */
.cal-rows { list-style: none; margin: 4px 0 0; padding: 0; font-family: var(--f-type); }
.cal-rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto 3.4ch; align-items: baseline; column-gap: 12px; padding: 11px 0 13px; border-top: 1px solid var(--tile-edge); font-size: 21px; line-height: 1.1; color: var(--text); }
.cal-rows li:first-child { border-top: 0; padding-top: 4px; }
.cal-rows small { font-size: 18px; color: var(--ink-soft); white-space: nowrap; }
.cal-rows .cr-v, .cal-rows .cr-p { text-align: right; white-space: nowrap; }
.cal-rows .cr-v { color: var(--ink-soft); }
.cal-rows .cr-bar { grid-column: 1 / -1; height: 10px; margin-top: 7px; border-radius: 3px; background: #e2e3f3; overflow: hidden; }
.cal-rows .cr-bar i { display: block; height: 100%; min-width: 3px; border-radius: 3px; background: var(--accent-lip); }
@media (max-width: 374px) { .cal-rows li { font-size: 19px; column-gap: 9px; } .cal-rows small { font-size: 17px; } }
@media (prefers-reduced-motion: no-preference) { .cal-rows .cr-bar i { transform-origin: left; animation: cr-grow .9s cubic-bezier(.22, 1, .36, 1) backwards; } }
@keyframes cr-grow { from { transform: scaleX(0); } }` }],
    B: [JS_COLORS, CALS, NAMES, ...fig,
      { file: PAGE, find: STACK_JS, put: STACK_JS.replace("min-width:max-content;padding:0 6px;", "").replace(`            Math.round(p[1]) + "%</div>";`, `            (p[1] > 7 ? Math.round(p[1]) + "%" : "") + "</div>";`) },
      { file: PAGE, find: LEGEND_JS, put: `        document.getElementById("r-legend").innerHTML = parts.map(function (p, i) {
          return '<span><i style="background:' + p[2] + '"></i><b>' + NAMES[p[0]] + ' <small>' + p[0] + '</small></b><em class="v">' + B.fmt(cals[i]) + ' cal</em><em class="v">' + p[1] + '%</em></span>';
        }).join("");` },
      { file: PAGE, find: `<div class="stack" id="r-stack"></div>\n        <div class="legend" id="r-legend" style="flex-direction:column;align-items:flex-start"></div>`, put: `<div class="stack stack-2" id="r-stack"></div>\n        <div class="cal-key" id="r-legend"></div>` },
      { file: "assets/css/day.css", append: `/* TDEE, "Where your calories go": one bar, and a key that carries the calories */
html body.clean .stack.stack-2 { height: 40px; border: 0; gap: 2px; background: none; border-radius: 10px; margin: 4px 0 8px; }
html body.clean .stack.stack-2 > div { border: 0; font-family: var(--f-type); font-size: 20px; }
.cal-key { font-family: var(--f-type); font-size: 21px; line-height: 1.1; color: var(--text); }
.cal-key span { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto 3.4ch; align-items: baseline; column-gap: 10px; padding: 9px 0; border-top: 1px solid var(--tile-edge); }
.cal-key span:first-child { border-top: 0; }
.cal-key i { width: 14px; height: 14px; border-radius: 4px; align-self: center; }
.cal-key b { font-weight: 400; } .cal-key em { font-style: normal; text-align: right; white-space: nowrap; }
.cal-key em:nth-of-type(1) { color: var(--ink-soft); }
.cal-key small { font-size: 18px; color: var(--ink-soft); }
@media (max-width: 374px) { .cal-key { font-size: 19px; } }` }],
  },
};
