// Exploration. A laptop shows the phone's home page: a 430px column, and Training is under the fold. From 1000px wide, Nutrition and Training stand side by side.
export default {
  id: "X3", title: "A home page made for a laptop",
  variants: { only: [
    { file: "assets/css/day.css", append: `/* home on a wide screen: the two sections side by side, everything in one view */
@media (min-width: 1000px) {
  html body main.home { max-width: 1040px; }
  html body main.home > .panel { display: grid; grid-template: auto 1fr auto / 1fr 1fr; column-gap: 40px; padding: 26px 28px 16px; }
  html body main.home > .panel > .group { margin: 0; min-width: 0; }
  html body main.home > .panel > .group:first-child { grid-row: 1 / span 2; }
  html body main.home > .panel > .later { grid-column: 2; align-self: end; margin-bottom: 4px; }
  html body main.home > .panel > .foot { grid-column: 1 / -1; }
  html body main.home .tiles { gap: 14px 12px; }
}` },
  ] },
};
