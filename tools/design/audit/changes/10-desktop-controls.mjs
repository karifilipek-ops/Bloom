// Laptop and iPad: the weight box and sliders stretch the full 754px panel under a 440px Gender and above a 440px Calculate.
export default {
  id: "10", title: "Laptop controls at a sensible size",
  variants: { only: [{ file: "assets/css/day.css", append: `/* from a tablet up, one-line controls share the width of the choice buttons and Calculate (440px), centred under their label */
@media (min-width: 700px) {
  html body.clean form.calc:not(.form-left) .field.full > :is(.stepper, .unit-wrap, input[type="range"], .range-ends, .trail, .row), html body.clean form.calc:not(.form-left) .field.full > .hint { max-width: 440px; margin-left: auto; margin-right: auto; }
  html body.clean form.calc:not(.form-left) .field.full > :is(.stepper, .unit-wrap, input[type="range"]) { width: 100%; }
  html body.clean form.calc:not(.form-left) .field.full > input[type="range"] { display: block; }
  html body.clean form.calc:not(.form-left) .field.full > .bf-guide:not([open]) { display: flex; justify-content: center; }
}` }] },
};
