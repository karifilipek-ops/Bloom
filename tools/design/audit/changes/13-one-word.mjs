// The same thing is written different ways: LBS / LB / lb, G/DAY / g, Gender / Sex, VO2 / a VO₂ whose small 2 isn't in the site's font.
const V = "vo2-max-calculator/index.html";
export default {
  id: "13", title: "One way to write a unit",
  variants: { only: [
    { file: V, find: "₂", put: "2", times: 9 },
    { file: "calorie-calculator-tdee/index.html", find: `(u === "metric" ? " kg" : " lbs")`, put: `(u === "metric" ? " kg" : " lb")` },
    { file: "protein-calculator-1/index.html", find: `(u === "metric" ? " kg." : " lbs.")`, put: `(u === "metric" ? " kg." : " lb.")` },
    { file: "1-rep-max-calculator/index.html", find: `id="sex-l">Gender</div>`, put: `id="sex-l">Sex</div>` },
    ...["calorie-calculator-tdee", "how-long-should-i-diet-calculator", "muscle-gain-potential-calculator", "protein-calculator-1"].map((p) => ({ file: p + "/index.html", find: `<span class="label">Gender</span>`, put: `<span class="label">Sex</span>` })),
    { file: "assets/css/day.css", append: `/* units keep their own spelling: lb, kg, g, cal, ml/kg/min */
html body.clean .results :is(.big .v small, .stat .v, .goal-target .u, .gauge-tick) { text-transform: none; }
html body.clean .results .big .v small { letter-spacing: .03em; }` },
  ] },
};
