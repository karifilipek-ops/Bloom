// Logbook rows are 77px tall for one line of numbers: seven days fit on a phone screen.
export default {
  id: "14", title: "Two weeks of weigh-ins on one screen",
  variants: { only: [{ file: "assets/css/members.css", append: `/* the logbook: one line a day (the pen keeps its 48px tap area); a note adds its own line */
html body .mb-book td { padding: 1px 0; vertical-align: middle; line-height: 1.15; }
html body .mb-book td small { margin: 0 0 6px; }
html body .mb-book tr:has(small) td { padding-top: 7px; }` }] },
};
