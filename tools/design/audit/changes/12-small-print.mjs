// Hints, notes and callouts are led at 29px on 17px letters: every explanation reads as separate lines.
export default {
  id: "12", title: "Small print that holds together",
  variants: { only: [
    { file: "assets/css/day.css", append: `/* hints, notes and explanations: lines close enough to read as one paragraph, and further from the next thing */
html body.clean .field .hint, html body.clean .calc .hint, html body.clean .goal-foot, html body.clean .sec-p, html body.clean .note { line-height: 1.18; }
html body.clean .field .hint { margin-top: 9px; }
html body.clean .callout, html body.clean .test-info p, html body.clean .learn-sub { line-height: 1.22; }
html body.clean .faq .body, html body.clean .method .body, html body.clean .test-info ol, html body.clean .faq .body p.tldr, html body.clean .parts .part p { line-height: 1.26; }
html body.clean .faq .body p, html body.clean .method .body p { margin-bottom: 14px; }` },
    { file: "assets/css/members.css", append: `/* the weight tracker's smallest labels (10.6 and 12.5px on screen) come up to the size of the rest of the small print */
html body .wt-st span { font-size: 15.5px; letter-spacing: .05em; }
html body .wt-predtop span { font-size: 15.5px; letter-spacing: .03em; white-space: nowrap; }` },
    { file: "assets/css/weight-tracker.css", append: `/* the same sizes when signed out (members.css has the signed-in ones) */
html body .wt-example .wt-st span { font-size: 15.5px; letter-spacing: .05em; }` }] },
};
