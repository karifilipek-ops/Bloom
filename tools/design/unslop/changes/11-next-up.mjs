// Next up: a white box, inside the results panel, holding a label and a button. The box looks like another result and the button is the only thing in it.
// The label and the button stay exactly as you set them (23 Dec); only the box around them goes.
export default {
  id: "11", title: "Next up without its box",
  variants: { only: [
    { file: "assets/css/day.css", append: `/* Next up: its label and its button, on the page itself */
html body.clean main a.next-card { background: none; border: 0; box-shadow: none; padding: 6px 0 4px; }
html body.clean main a.next-card:hover, html body.clean main a.next-card:active { background: none; box-shadow: none; }` },
  ] },
};
