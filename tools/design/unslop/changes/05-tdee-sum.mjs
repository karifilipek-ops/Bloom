// Calorie Calculator, "Where your calories go": percentages of a number, a key to decode, no calories, and BMR said twice.
// The four parts become the sum they are: each bar starts where the one above it stopped, and the last one is the whole day.
const PAGE = "calorie-calculator-tdee/index.html", CSS = "assets/css/day.css";
const INFO = (id, name, body) => `<button class="info" type="button" aria-expanded="false" aria-controls="${id}" aria-label="What is ${name}?">?</button><div class="info-pop" id="${id}" role="note" hidden>${body}</div>`;
const LBM = "<b>Lean body mass.</b> Everything you weigh that isn&rsquo;t fat: muscle, bone, organs and water.", BMR = "<b>Basal metabolic rate.</b> The calories your body burns at complete rest, just keeping you alive. Roughly what you&rsquo;d burn lying in bed all day.";
const RAMP = { BMR: "#8c80dc", NEAT: "#bcb2f6", TEF: "#dedafb", EAT: "#4d5170" };
const fig = [["#9d91be", "#242424", "BMR"], ["#e9e6f3", "#242424", "NEAT"], ["#e2e2e8", "#242424", "TEF"], ["#242424", "#fff", "EAT"]].flatMap(([bg, ink, k]) => [
  { file: PAGE, find: `<span class="tf-chip" style="background:${bg};color:${ink}">${k}</span>`, put: `<span class="tf-chip" style="background:${RAMP[k]};color:${k === "EAT" ? "#fff" : "#1d1b2e"}">${k}</span>` },
  { file: PAGE, find: `;background:${bg};color:${ink}"><b>${k}</b>`, put: `;background:${RAMP[k]};color:${k === "EAT" ? "#fff" : "#1d1b2e"}"><b>${k}</b>` },
  { file: PAGE, find: `<div class="part-top"><i style="background:${bg}"></i><span class="part-k">${k}</span>`, put: `<div class="part-top"><i style="background:${RAMP[k]}"></i><span class="part-k">${k}</span>` },
]);
export default {
  id: "05", title: "Your calories, as the sum they are",
  variants: { only: [
    { file: PAGE, find: `        <div class="stats bd-stats">
          <div class="stat"><div class="k">LBM ${INFO("i-lbm", "LBM", LBM)}</div><div class="v" id="r-lbm"></div><div class="s">Lean body mass</div></div>
          <div class="stat"><div class="k">BMR ${INFO("i-bmr", "BMR", BMR)}</div><div class="v" id="r-bmr"></div><div class="s">Burned at rest</div></div>
        </div>
        <div class="stack" id="r-stack"></div>
        <div class="legend" id="r-legend" style="flex-direction:column;align-items:flex-start"></div>`,
      put: `        <div class="sum">
          <div class="sum-row" style="--c:${RAMP.BMR}"><div class="k">Body at rest <small>BMR</small> ${INFO("i-bmr", "BMR", BMR)}</div><div class="v"><span class="sr-only" id="r-bmr"></span><span id="r-s0" aria-hidden="true"></span></div><i id="r-b0"></i></div>
          <div class="sum-row" style="--c:${RAMP.NEAT}"><div class="k">Steps &amp; movement <small>NEAT</small></div><div class="v">+ <span id="r-s1"></span></div><i id="r-b1"></i></div>
          <div class="sum-row" style="--c:${RAMP.NEAT}"><div class="k">Digesting food <small>TEF</small></div><div class="v">+ <span id="r-s2"></span></div><i id="r-b2"></i></div>
          <div class="sum-row" style="--c:${RAMP.NEAT}"><div class="k">Exercise <small>EAT</small></div><div class="v">+ <span id="r-s3"></span></div><i id="r-b3"></i></div>
          <div class="sum-row sum-all" style="--c:#1d1b2e"><div class="k">Your day <small>TDEE</small></div><div class="v">= <span id="r-s4"></span></div><i style="--w:100%"></i></div>
        </div>
        <div class="sum-lean">Worked out from <span class="v" id="r-lbm"></span> of lean mass ${INFO("i-lbm", "LBM", LBM)}</div>` },
    { file: PAGE, find: `        parts.forEach(function (p) { p[1] = Math.round(p[1] / tdee * 100); });
        parts[0][1] += 100 - parts.reduce(function (t, p) { return t + p[1]; }, 0);   // keep total at 100%
        var NAMES = { BMR: "Basal metabolic rate", NEAT: "Steps & daily movement", TEF: "Digesting food", EAT: "Exercise" };
        document.getElementById("r-stack").innerHTML = parts.filter(function (p) { return p[1] > 0.05; }).map(function (p) {
          return '<div style="flex:' + p[1] + ' 1 0;min-width:max-content;padding:0 6px;background:' + p[2] + ';color:' + p[3] + '" title="' + p[0] + ': ' + Math.round(p[1]) + '%">' +
            Math.round(p[1]) + "%</div>";
        }).join("");
        document.getElementById("r-legend").innerHTML = parts.map(function (p) {
          return '<span><i style="background:' + p[2] + '"></i><strong style="font-weight:600">' + p[0] + " " + Math.round(p[1]) + "%</strong> · " + NAMES[p[0]] + "</span>";
        }).join("");`, put: `        // whole calories that add up to the total shown: digesting food, an estimate itself, takes the rounding
        var cals = parts.map(function (p) { return Math.round(p[1]); }), all = Math.round(tdee), from = 0;
        cals[2] = all - cals[0] - cals[1] - cals[3];
        cals.forEach(function (c, i) {
          var bar = document.getElementById("r-b" + i);
          document.getElementById("r-s" + i).textContent = B.fmt(c);
          bar.style.setProperty("--x", from / all * 100 + "%"); bar.style.setProperty("--w", c / all * 100 + "%");
          from += c;
        });
        document.getElementById("r-s4").textContent = B.fmt(all);` },
    ...fig,
    { file: CSS, append: `/* TDEE, "Where your calories go": the day as a sum. Each bar starts where the one above it stopped, so the four climb to the total. */
.sum { font-family: var(--f-type); color: var(--text); }
.sum-row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; column-gap: 12px; padding: 8px 0 10px; }
.sum-row .k { font-size: 21px; line-height: 1.1; } .sum-row .k small { font-size: 18px; color: var(--ink-soft); }
html body.clean .results .sum-row .v { font-size: 25px; line-height: 1; letter-spacing: 0; white-space: nowrap; }
.sum-row > i { grid-column: 1 / -1; display: block; height: 12px; margin-top: 7px; background: #e2e3f3; position: relative; }
.sum-row > i::after { content: ""; position: absolute; top: 0; bottom: 0; left: var(--x, 0%); width: var(--w, 0%); min-width: 3px; background: var(--c); }
.sum-row > i::before { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: var(--x, 0%); background: #d0caf5; }      /* what is already counted */
.sum-all { margin-top: 6px; padding-top: 12px; border-top: 2px solid var(--text); }
.sum-lean { margin: 12px 0 26px; font-family: var(--f-type); font-size: 18px; color: var(--ink-soft); }
html body.clean .results .sum-lean .v { display: inline; font-size: inherit; letter-spacing: 0; color: var(--text); }
html body.clean .tdee-fig .tf-bar { border: 0; gap: 2px; background: none; } html body.clean .tdee-fig .tf-bar > div { border: 0; } html body.clean .tdee-fig .tf-chip { border: 0; }
@media (prefers-reduced-motion: no-preference) {
  .sum-row > i::after { transform-origin: left; animation: sum-grow .34s cubic-bezier(.22, 1, .36, 1) backwards; }
  .sum-row:nth-child(2) > i::after { animation-delay: .22s; } .sum-row:nth-child(3) > i::after { animation-delay: .4s; } .sum-row:nth-child(4) > i::after { animation-delay: .54s; } .sum-row:nth-child(5) > i::after { animation-delay: .7s; }
}
@keyframes sum-grow { from { transform: scaleX(0); } }` },
  ] },
};
