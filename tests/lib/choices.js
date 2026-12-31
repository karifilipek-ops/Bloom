// The calculators open with nothing chosen (sex, workout hours, age, goal), and ask for whatever is missing. Suites that
// are about something else fill those in here, the moment Calculate is pressed, with the first button of each.
// tests/answers.browser.js checks the asking itself, without this.
//   await ctx.addInitScript(choices);
const choices = () => {
  if (!/calorie|protein|vo2|diet|muscle/.test(location.pathname)) return;
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "form") return;
    for (const name of ["sex", "hours", "age", "goal"]) {
      const g = e.target.querySelector('.seg[data-name="' + name + '"][data-unset]');
      if (g && !g.querySelector('[aria-pressed="true"]')) g.querySelector("button").click();
    }
  }, true);
};
module.exports = { choices };
