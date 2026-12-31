// Lines that repeat what is already on screen. Four kinds, nine places, no information lost.
const FAQ = ["calorie-calculator-tdee", "protein-calculator-1", "fiber-calculator", "how-long-should-i-diet-calculator", "vo2-max-calculator", "1-rep-max-calculator", "muscle-gain-potential-calculator"].map((p) => ({ file: `${p}/index.html`, find: `      <p class="learn-sub">Tap a question to open it.</p>\n`, put: "" }));
export default {
  id: "10", title: "Lines that repeat the screen",
  variants: { only: [
    ...FAQ,
    { file: "calorie-calculator-tdee/index.html", find: `        <p class="goal-foot">Estimates based on your TDEE.</p>\n`, put: "" },
    { file: "how-long-should-i-diet-calculator/index.html", find: `"Aim to stay in a deficit between " + lo + " and " + hi + " weeks to reach your goal without losing muscle. That's roughly " + date(minWk) + " to " + date(maxWk) + "."`, put: `"You'd get there between " + date(minWk).replace(date(maxWk).slice(-6), "").replace(" ", "\u00A0") + " and " + date(maxWk).replace(" ", "\u00A0") + ", without losing muscle."` },
    { file: "assets/css/day.css", append: `/* a question list opens under its title, now that no line stands between them */
html body.clean main .learn-h + .faq { margin-top: 14px; }` },
  ] },
};
