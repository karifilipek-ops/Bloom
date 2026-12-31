// Protein and Fiber results: the answer is said three times (the card, the Min/Max strip or range card, the gauge's tag).
// A: one picture, in the card: your number, and where it sits in the range. B: the card and the gauge stay, the strip between them goes.
const P = "protein-calculator-1/index.html", F = "fiber-calculator/index.html", FJS = "assets/js/fiber.js", CSS = "assets/css/day.css";
const STAR = `<svg width="28" height="28" viewBox="0 0 7 7" shape-rendering="crispEdges"><path fill="#fff" d="M3 0h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM3 6h1v1h-1zM3 1h1v1h-1zM2 2h3v3h-3zM1 3h1v1h-1zM5 3h1v1h-1zM3 5h1v1h-1z"/></svg>`;
const P_STRIP = `        <div class="stats pair">
          <div class="stat"><div class="k">Minimum</div><div class="v"><span id="r-min"></span><small>g/day</small></div><div class="s">The least for optimal progress</div></div>
          <div class="stat"><div class="k">Maximum</div><div class="v"><span id="r-max"></span><small>g/day</small></div><div class="s">Past this, no extra benefit</div></div>
        </div>
`;
const P_GAUGE = `        <div class="gauge" id="gauge" aria-hidden="true">
          <div class="gauge-pin" id="g-pin"><img class="px" src="/assets/icons/protein.svg" alt=""><span id="g-pin-t"></span></div>
          <div class="gauge-track">
            <span class="z-low" id="g-low"><em>Low</em></span>
            <span class="z-target" id="g-target"><em>Target zone</em></span>
            <span class="z-high" id="g-high"><em>High</em></span>
          </div>
          <div class="gauge-tick" id="g-min"></div>
          <div class="gauge-tick" id="g-max"></div>
        </div>
`;
const F_RANGE = `        <div class="stats fb-range" id="r-range-stat">
          <div class="stat"><div class="k">Daily optimal range</div><div class="v"><span id="r-range"></span><wbr><small>g/day</small></div><div class="s">12&ndash;16&nbsp;g per 1,000&nbsp;calories</div></div>
        </div>
`;
const F_GAUGE = `        <div class="gauge fb-gauge" id="gauge" aria-hidden="true">
          <div class="gauge-pin" id="g-pin"><b class="fb-pin-k">Target</b><span id="g-pin-t"></span></div>
          <div class="gauge-track">
            <span class="z-low"></span>
            <span class="z-target"><em>Optimal range</em></span>
            <span class="z-high"></span>
          </div>
          <div class="gauge-tick" id="g-min"></div>
          <div class="gauge-tick" id="g-max"></div>
        </div>
`;
const pMain = (inner) => ({ file: P, find: `          <div class="v"><span id="r-opt"></span> <small>g/day</small></div>
          <div class="s">Your estimated daily target</div>
        </div>
${P_STRIP}${P_GAUGE}`, put: inner });
export default {
  id: "03", title: "One answer, said once",
  variants: {
    A: [
      pMain(`          <div class="v"><span id="r-opt"></span> <small>g/day</small></div>
          <div class="rng">
            <div class="rng-bar" aria-hidden="true"><i id="r-spot">${STAR}</i></div>
            <div class="rng-ends">
              <div><span class="v"><span class="sr-only">Minimum </span><span id="r-min"></span>g</span><p>The least for optimal progress</p></div>
              <div><span class="v"><span class="sr-only">Maximum </span><span id="r-max"></span>g</span><p>Past this, no extra benefit</p></div>
            </div>
          </div>
        </div>
`),
      { file: P, find: `        // Gauge: scale runs from 0 to 125% of the maximum
        var end = max * 1.25, pct = function (v) { return Math.max(0, Math.min(100, v / end * 100)); };
        document.getElementById("g-low").style.flex = pct(min);
        document.getElementById("g-target").style.flex = pct(max) - pct(min);
        document.getElementById("g-high").style.flex = 100 - pct(max);
        var tick = function (id, v, label) { var t = document.getElementById(id); t.style.left = pct(v) + "%"; t.textContent = label + " " + B.fmt(v) + "g"; };
        tick("g-min", min, "Min"); tick("g-max", max, "Max");
        document.getElementById("g-pin").style.left = pct(opt) + "%";
        document.getElementById("g-pin-t").textContent = B.fmt(opt) + "g";
`, put: `        // The star on the bar: the bar runs from the minimum to the maximum, and the formula never leaves it
        document.getElementById("r-spot").style.left = Math.max(0, Math.min(100, (opt - min) / (max - min) * 100)) + "%";
` },
      { file: F, find: `          <div class="s" id="r-target-s"></div>
        </div>
${F_RANGE}${F_GAUGE}`, put: `          <div class="s" id="r-target-s"></div>
          <div class="rng rng-mid" id="r-range-stat">
            <div class="rng-bar" aria-hidden="true"><i id="r-spot">${STAR}</i></div>
            <div class="rng-ends">
              <div aria-hidden="true"><span class="v" id="r-low"></span></div>
              <p>Optimal range<span class="sr-only">: <span id="r-range"></span> g/day</span><br>12&ndash;16&nbsp;g per 1,000&nbsp;cal</p>
              <div aria-hidden="true"><span class="v" id="r-high-end"></span></div>
            </div>
          </div>
        </div>
` },
      { file: FJS, find: `    // Optimal range graphic: the range fills the middle 60% of the track, so both ends and a marker sitting
    // exactly on either end stay clear of the panel's edges. The marker sits at (target - low) / (high - low).
    var gauge = $("gauge");
    gauge.hidden = min;
    if (!min) {
      var PAD = 20, at = function (f) { return PAD + f * (100 - 2 * PAD); };
      $("g-pin").style.left = at(p.position) + "%";
      $("g-pin-t").textContent = g(p.target) + "g";
      $("g-min").style.left = at(0) + "%"; $("g-min").textContent = g(p.low) + "g";
      $("g-max").style.left = at(1) + "%"; $("g-max").textContent = g(p.high) + "g";
    }
`, put: `    // The bar in the card runs from the low end of the range to the high end; the star sits at (target - low) / (high - low).
    if (!min) {
      $("r-spot").style.left = p.position * 100 + "%";
      $("r-low").textContent = g(p.low) + "g";
      $("r-high-end").textContent = g(p.high) + "g";
    }
` },
      { file: CSS, append: `/* Protein, Fiber: the range is part of the answer. A row of lit blocks from its low end to its high end, and the wordmark's star where you are. */
html body.clean main .rng { max-width: 420px; margin: 20px auto 2px; padding: 0 16px; text-align: left; font-family: var(--f-type); }
html body.clean main .rng[hidden] { display: none; }
.rng-bar { position: relative; height: 14px; background: repeating-linear-gradient(to right, var(--accent) 0 10px, transparent 10px 13px); }
.rng-bar i { position: absolute; top: 50%; width: 28px; height: 28px; margin: -14px 0 0 -14px; }
.rng-bar i::before { content: ""; position: absolute; inset: 7px -3px; background: #1d1b2e; }      /* the star stands in a gap of its own */
.rng-bar svg { position: relative; display: block; }
.rng-ends { display: flex; justify-content: space-between; gap: 10px; margin-top: 12px; }
.rng-ends > div { flex: 0 1 50%; } .rng-ends > div:last-child { text-align: right; }
html body.clean main .results .big.main.main .rng-ends .v { display: block; margin: 0; color: #fff; font-size: 25px; line-height: 1; letter-spacing: .02em; text-shadow: none; }
.rng-ends p { margin: 3px 0 0; color: #cfc8f5; font-size: 18px; line-height: 1.1; letter-spacing: .02em; text-wrap: balance; }
.rng-mid .rng-ends { gap: 8px; } .rng-mid .rng-ends > div { flex: none; } .rng-mid .rng-ends p { margin-top: 1px; text-align: center; }
@media (prefers-reduced-motion: no-preference) { .rng-bar i { transition: left .5s cubic-bezier(.2, .8, .2, 1); } }` },
    ],
    B: [
      pMain(`          <div class="v"><span id="r-opt"></span> <small>g/day</small></div>
        </div>
${P_GAUGE.replace(`<span id="g-pin-t"></span></div>`, `<span id="g-pin-t"></span></div>`).replace(` aria-hidden="true"`, "").replace(/<em>(Low|High)<\/em>/g, "").replace(`<div class="gauge-tick" id="g-min"></div>`, `<div class="gauge-tick" id="g-min"></div>`)}        <div class="gauge-say"><p>The least for optimal progress</p><p>Past this, no extra benefit</p></div>
        <span class="sr-only">Minimum <span id="r-min"></span> g/day, maximum <span id="r-max"></span> g/day</span>
`),
      { file: P, find: `        // Gauge: scale runs from 0 to 125% of the maximum
        var end = max * 1.25, pct = function (v) { return Math.max(0, Math.min(100, v / end * 100)); };`, put: `        // Gauge: the target zone fills the middle 60%, like Fiber's, so what stands under its two ends has room
        var pct = function (v) { return Math.max(0, Math.min(100, 20 + 60 * (v - min) / (max - min))); };` },
      { file: F, find: F_RANGE, put: "" },
      { file: F, find: `<span class="z-target"><em>Optimal range</em></span>`, put: `<span class="z-target"><em>Optimal range</em></span>`.replace("Optimal range", "Optimal range") },
      { file: F, find: `          <div class="gauge-tick" id="g-min"></div>
          <div class="gauge-tick" id="g-max"></div>
        </div>
`, put: `          <div class="gauge-tick" id="g-min"></div>
          <div class="gauge-tick" id="g-max"></div>
        </div>
        <span class="sr-only" id="r-range-stat">Daily optimal range <span id="r-range"></span> g/day</span>
` },
      { file: CSS, append: `/* Protein, Fiber: the strip between the card and the gauge is gone; what its two halves said stands under the gauge's ends */
html body.clean main .results .big.main + .gauge { margin-top: 96px; }
.gauge-say { display: flex; justify-content: space-between; margin: -10px 0 18px; font-family: var(--f-type); font-size: 18px; line-height: 1.1; color: var(--ink-soft); text-align: center; }
.gauge-say p { flex: 0 1 40%; margin: 0; text-wrap: balance; }` },
    ],
  },
};
