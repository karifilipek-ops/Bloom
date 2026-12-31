// Calorie Calculator results: the number they came for sits a screen and a half down, under lean mass, BMR and a breakdown.
const PAGE = "calorie-calculator-tdee/index.html";
export default {
  id: "02", title: "What do I eat? comes second, not last",
  variants: { only: [
    { file: PAGE, move: `        <h2 style="margin-top:28px">Find your daily target</h2>`, to: `        <details class="more">\n          <summary>Compare activity levels</summary>`, before: `        <div class="stats">\n          <div class="stat"><div class="k">LBM ` },
    { file: PAGE, find: `        <div class="stats">\n          <div class="stat"><div class="k">LBM `, put: `        <h2 class="bd-h">Where your calories go</h2>\n        <div class="stats bd-stats">\n          <div class="stat"><div class="k">LBM ` },
    { file: PAGE, find: `        <div class="sub-h">Where your calories go</div>\n`, put: "" },
    { file: "assets/css/day.css", append: `/* TDEE results: the target comes right after maintenance; what it's made of comes after both */
html body.clean .results .bd-h { margin: 34px 0 12px; font-family: var(--f-type); font-size: var(--t-section-h); letter-spacing: var(--tr-section-h); line-height: 1; text-transform: uppercase; }
html body.clean .results .bd-stats { margin-bottom: 16px; }` },
  ] },
};
