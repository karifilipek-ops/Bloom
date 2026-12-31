// Optional: the left-aligned form 1-Rep Max already has, on the other calculators.
const forms = ["calorie-calculator-tdee", "protein-calculator-1", "how-long-should-i-diet-calculator", "muscle-gain-potential-calculator", "vo2-max-calculator", "fiber-calculator"];
export default {
  id: "X2", title: "Labels on the left, like 1-Rep Max",
  variants: { only: [
    ...forms.map((p) => ({ file: p + "/index.html", find: `<form class="calc split" id="form" novalidate>`, put: `<form class="calc split form-left" id="form" novalidate>` })),
    { file: "assets/css/day.css", append: `/* left-aligned forms: the goal question and slider ends follow the labels */
html body.clean main .form-left :is(.goal-k, .goal-ask) { text-align: left; }
html body.clean main .form-left .seg:not(.hr-tiles):not(.seg-tab):not(.chips) { justify-content: flex-start; }` },
  ] },
};
