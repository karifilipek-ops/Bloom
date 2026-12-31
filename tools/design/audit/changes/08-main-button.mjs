// "Do this next" is drawn four ways: Calculate, Save, Start tracking free and the weigh-in buttons.
const KEY = `background: var(--mb-action, #bcb2f6); color: #1d1b2e; border: 1px solid #aa9ff0; border-radius: 12px; box-shadow: 0 5px 0 #8c80dc;`;
const MEMBERS = "assets/css/members.css";
const shared = `/* the main button: one key everywhere, the calculators' own (Starlight Lavender, a lavender edge, 12px corners, a 5px lip) */
html body .mb-btn:not(.mb-ghost):not(.wt-btn-danger), html body .wt-ctabox .wt-cta { ${KEY} min-height: 56px; font-size: 24px; letter-spacing: .06em; }
html body .mb-btn:not(.mb-ghost):not(.wt-btn-danger):active, html body .mb-btn.mb-press:not(.mb-ghost):not(.wt-btn-danger), html body .wt-ctabox .wt-cta:active { transform: translateY(4px); box-shadow: 0 1px 0 #8c80dc; }
@media (max-width: 360px) { html body .mb-btn:not(.mb-ghost):not(.wt-btn-danger) { font-size: 21px; letter-spacing: .04em; } }`;
const calc = { file: "assets/css/day.css", append: `/* the main button: Calculate and "Start tracking free", 56px with a 5px lip (members.css has the rest) */
html body.clean .calc .actions .btn, html body .wt-ctabox .wt-cta.btn { min-height: 56px; box-shadow: 0 5px 0 var(--accent-lip); border: 1px solid var(--accent-edge); border-radius: 12px; }
html body.clean .calc .actions .btn:active, html body .wt-ctabox .wt-cta.btn:active { transform: translateY(4px); box-shadow: 0 1px 0 var(--accent-lip); }
@media (min-width: 700px) { html body .bm-save.bm-beta .bm-savebtn { max-width: 440px; margin-inline: auto; } }` };
export default {
  id: "08", title: "One main button",
  variants: {
    A: [calc, { file: MEMBERS, append: shared }],
    B: [calc, { file: MEMBERS, append: shared + `
/* on a result, Save is the white key (as on Where Do You Rank), so "Next up" is the one lavender step */
html body .bm-save.bm-beta .bm-savebtn.mb-btn:not(.mb-ghost):not(.wt-btn-danger) { background: #fff; border-color: #c1c5e3; box-shadow: 0 5px 0 #bdc2e1; }
html body .bm-save.bm-beta .bm-savebtn.mb-btn:not(.mb-ghost):not(.wt-btn-danger):active { box-shadow: 0 1px 0 #bdc2e1; }` }],
  },
};
