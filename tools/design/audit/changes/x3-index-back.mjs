// Optional: the Supplement Research Index hides the "Back to all tools" button every other tool shows.
export default {
  id: "X3", title: "A way back from the Supplement Index",
  variants: { only: [{ file: "supplement-research-index/sx.css", append: `/* the list's own way back to every tool: an arrow on phones, the full button from a laptop up */
html body.clean.sx[data-view="index"] .site-header .nav, html body.clean.sx[data-view="index"] .site-header .nav:not(:focus-within) { position: static; grid-column: 1; grid-row: 1; justify-self: start; width: auto; height: auto; overflow: visible; clip-path: none; }
@media (max-width: 859px) { html body.clean.sx[data-view="index"] .site-header .alltools { width: 40px; padding: 0; gap: 0; font-size: 0; } }` }] },
};
