// The night answers: white digits with a pale lavender copy behind them. The copy fills the counters, so 82 reads as 02.
// The two newest dark panels (1-Rep Max's level, Where Do You Rank) already use a darker copy; this gives the older ones the same.
const LIP = "max(2px, .06em) max(2px, .06em) 0 #655d9f";
export default {
  id: "04", title: "Big numbers you can read at a glance",
  variants: { only: [
    { file: "assets/css/day.css", find: "font-size: clamp(56px, 15vw, 72px); text-shadow: var(--px-drop); }   /* same size and shadow as the TDEE number above */", put: `font-size: clamp(56px, 15vw, 72px); text-shadow: ${LIP}; }   /* on night the copy behind a digit is the dark violet of 1-Rep Max's level, so its holes stay open */` },
    { file: "assets/css/day.css", find: "html body.clean main .results:not(:has(.goal-target)) .big.main .v { color: #fff; }", put: `html body.clean main .results:not(:has(.goal-target)) .big.main .v { color: #fff; }\nhtml body.clean main .results:not(:has(.goal-target)) .big.main:not(.rk-card) > .v { text-shadow: ${LIP}; }` },
  ] },
};
