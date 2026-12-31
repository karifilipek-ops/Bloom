// Result figures sit in separate boxes; three of them make a 2 + 1 with a full-width orphan.
export default {
  id: "11", title: "Result figures in one strip",
  variants: { only: [{ file: "assets/css/day.css", append: `/* the figures under an answer: one white strip, a column each, like Trend / Latest / Per week on the weight tracker */
html body.clean .results .stats:not(.fb-range) { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 0; border: 1px solid var(--tile-edge); border-radius: 14px; background: #fff; }
html body.clean .results .stats:not(.fb-range) > .stat, html body.clean .results .stats:not(.fb-range) > .stat:last-child:nth-child(odd) { grid-column: auto; min-width: 0; padding: 13px 12px 11px; border: 0; border-radius: 0; background: none; box-shadow: none; }
html body.clean .results .stats.stats:not(.fb-range) > .stat + .stat.stat { border-left: 1px solid var(--tile-edge); }
html body.clean .results .stats:not(.fb-range) .k { min-height: 24px; line-height: 24px; white-space: nowrap; }
html body.clean .results .stats:not(.fb-range) .v { margin: 3px 0 4px; line-height: 1; }
@media (max-width: 560px) {
  html body.clean .results .stats:not(.fb-range):has(> .stat:nth-child(3)) > .stat { padding: 12px 8px 10px 9px; }
  html body.clean .results .stats:has(> .stat:nth-child(3)) .k { font-size: 16px; letter-spacing: 0; }
  html body.clean .results .stats:has(> .stat:nth-child(3)) .v { font-size: 21px; letter-spacing: -.02em; white-space: nowrap; }
  html body.clean .results .stats:not(.fb-range):has(> .stat:nth-child(3)) { grid-auto-columns: minmax(min-content, 1fr); }
}
@media (max-width: 380px) { html body.clean .results .stats:has(> .stat:nth-child(3)) .v { font-size: 19px; } }
@media (max-width: 340px) { html body.clean .results .stats:has(> .stat:nth-child(3)) .k { font-size: 14px; } }` }] },
};
