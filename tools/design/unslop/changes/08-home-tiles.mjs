// Home: the same small arrow ten times. Every tile is a link, so it marks nothing, and it holds the corner where the eye starts.
// A: the tool's own icon takes that corner, in one line with its name. B: the arrows go and nothing else moves.
const HOME = "index.html", CSS = "assets/css/day.css";
const ARROW = `<svg class="ar" width="10" height="10" viewBox="0 0 5 5" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M2 0h3v1h-3zM3 1h2v1h-2zM2 2h1v1h-1zM4 2h1v1h-1zM1 3h1v1h-1zM0 4h1v1h-1z"/></svg>`;
const gone = { file: HOME, find: ARROW, put: "", times: 10 };
export default {
  id: "08", title: "Tiles without the arrows",
  variants: {
    A: [gone, { file: CSS, append: `/* home tiles: the icon stands where the arrow did, over the first letter of the name */
html body main.home .tile .ic { left: 11px; right: auto; }
html body main.home .tile .last { left: auto; right: 12px; }` }],
    B: [gone],
  },
};
