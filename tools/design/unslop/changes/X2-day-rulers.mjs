// Exploration. Day asks, night answers: dark panels are the site's way of saying "here is your answer", except on 1-Rep Max, Muscle Gain and Where Do You Rank, where the questions are dark too.
// The same ruler, same layout, same behavior, drawn in daylight.
const JS = "assets/js/dial.js", CSS = "assets/css/dial.css", SKY = "assets/js/sky.js";
export default {
  id: "X2", title: "Day asks, night answers",
  variants: { only: [
    { file: JS, find: `var C = { ink: "#fcfbff", sub: "#c9c8e5", grid: "#555574", track: "#40405e", faint: "#77779c", accent: "#83e5f6", inset: "#353450", on: "#1d1d36", wrong: "#ff9385" };`, put: `var C = { ink: "#1d1b2e", sub: "#4d5170", grid: "#c9cad2", track: "#dcddec", faint: "#8387a3", accent: "#6e5eae", inset: "#f0effb", on: "#ffffff", wrong: "#b3372b" };` },
    { file: SKY, find: `.hb-game, .hb-device, .dial, .orm-night, .lvl-card, .tbl-night, .sx-rank-card`, put: `.hb-game, .hb-device, .orm-night, .lvl-card, .tbl-night, .sx-rank-card` },
    { file: SKY, find: `".goal-target, .mb-night, .mb-ruler, .hb-game, .hb-device, .dial, .orm-night, .lvl-card, .tbl-night"`, put: `".goal-target, .mb-night, .mb-ruler, .hb-game, .hb-device, .orm-night, .lvl-card, .tbl-night"` },
    { file: CSS, append: `/* daylight: a question is asked on white, and the night is kept for the answer */
html body.clean main .dial { background: #fff; color: #1d1b2e; box-shadow: inset 0 0 0 1px #c9cad2, 0 4px 0 var(--tile-lip); }
html body.clean main .field-invalid .dial { box-shadow: 0 0 0 2px var(--err), 0 4px 0 2px var(--tile-lip); }
html body.clean main .dial .dial-zone:focus-visible { outline-color: #6e5eae; }
html body.clean main .dial .dial-exact { background: #fff; color: #1d1b2e; caret-color: #6e5eae; box-shadow: 0 0 0 2px #6e5eae; }
html body.clean main .dial .dial-exact::selection { background: #bcb2f6; color: #1d1b2e; }` },
  ] },
};
