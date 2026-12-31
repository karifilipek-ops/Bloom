// Supplement Research Index, the list: 62 rows say a name twice (HMB / HMB) and a study count, but not what the research found.
// Each row gets that supplement's best graded outcome from its own page. Nothing new is graded.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../.."), DIR = "supplement-research-index/", text = (f) => readFileSync(join(ROOT, DIR + f), "utf8");
const VIEW = DIR + "sx-view.js", CSS = DIR + "sx.css", PAGE = DIR + "index.html";
const COUNT = "least(d.n, d.f) + (d.n === 1 && !d.f ? ' study' : ' studies')";
const ENTRY = "btn('open:' + d.id + (worry ? ':safety' : ''), `${tag(d)}<span class=\"sx-dirtext\">${esc(d.name)}</span><span class=\"sx-dir-count\">${worry ? 'Safety' : " + COUNT + "}</span>${icon('more', 18)}`, 'sx-diritem')";
const LEAD = ` // a supplement's best graded outcome: one that got better, and not its own level in the blood (a test, not a benefit)
 const lead = d => { const r = d.rows.filter(r => r.grade !== 'F' && r.id !== d.id + '-levels'), top = r[0] || d.rows[0]; return r.find(x => x.grade === top.grade && x.direction === 'improves') || top }
 const leadHead = '<div class="sx-lead-head"><span>Supplement</span><span>Best evidence for</span>' + infoLink('Grades') + '</div>'
`;
const make = (row, css, foot) => {
  const js = [
    { file: VIEW, find: " // ---------- the directory ----------\n", put: " // ---------- the directory ----------\n" + LEAD },
    { file: VIEW, find: ENTRY, put: `worry ? ${ENTRY.replace("(worry ? ':safety' : '')", "':safety'").replace("${worry ? 'Safety' : " + COUNT + "}", "Safety")}\n  : ${row}` },
    { file: VIEW, find: `+ '<div class="sx-dirlist">' + supp + '</div>'`, put: `+ (both ? '' : leadHead) + '<div class="sx-dirlist">' + supp + '</div>'` },
  ];
  // the first screen is written into index.html by the page's own code (tools/supplement-index/build-site.js does the same)
  const draw = (code) => { const w = { window: {}, module: { exports: {} } }; vm.runInNewContext(text("data/index.js"), w); vm.runInNewContext(code, w); return w.module.exports(w.window.SX_INDEX).choices({ page: "index", q: "", mode: "supplements", topic: 0, plot: "creatine" }); };
  const before = text("sx-view.js"), after = js.reduce((t, o) => t.replace(o.find, () => o.put), before);
  return [...js, { file: PAGE, find: draw(before), put: draw(after) }, { file: CSS, append: css }];
};
const COMMON = `.sx .sx-lead-head { display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;margin:2px 2px 4px;color:var(--sx-faint);font-size:1.12rem }
.sx .sx-lead-head span:first-child { display:none }
.sx .sx-lead-head .sx-guide { min-height:44px;flex-direction:row-reverse }
.sx.sx .sx-diritem .sx-lead { display:block;font-size:1.16rem;line-height:1.05;margin-top:2px;color:#c3c4e0;overflow-wrap:anywhere }
.sx.sx .sx-diritem .sx-dirtext { line-height:1.02;padding-block:9px 8px }
`;
const claim = "<span class=\"sx-lead\">${esc(label(lead(d)))}</span>";
export default {
  id: "02", title: "The list tells you the verdict",
  variants: {
    // A: the tile is the grade, so its color finally means something. The count stays.
    A: make("btn('open:' + d.id, `<span class=\"sx-abbr sx-verdict ${gradeClass(lead(d).grade)}\"><span class=\"sx-sr\">Grade </span>${lead(d).grade}</span><span class=\"sx-dirtext\">${esc(d.name)}" + claim + "</span><span class=\"sx-dir-count\">${" + COUNT + "}</span>${icon('more', 18)}`, 'sx-diritem')",
      `/* the list: the tile is the grade of the supplement's best supported outcome, named under it */
${COMMON}.sx.sx .sx-diritem { --sx-abbr:54px }
.sx .sx-verdict { font-size:2.1rem }
.sx .sx-verdict.sx-gA { color:#11543e } .sx .sx-verdict.sx-gB { color:#204e7d } .sx .sx-verdict.sx-gC { color:#6d4503 } .sx .sx-verdict.sx-gD { color:#4b4e6a }
@container (min-width:621px) { .sx.sx .sx-diritem { --sx-abbr:66px } .sx.sx .sx-diritem .sx-lead { font-size:1.3rem } }`),
    // B: your short names stay; the grade stands where the count was
    B: make("btn('open:' + d.id, `${tag(d)}<span class=\"sx-dirtext\">${esc(d.name)}" + claim + "</span>${grade(lead(d))}${icon('more', 18)}`, 'sx-diritem')",
      `/* the list: the short names stay, and the grade of the best supported outcome stands at the end of the row */
${COMMON}.sx.sx .sx-diritem .sx-badge { min-width:35px }
@container (min-width:621px) { .sx.sx .sx-diritem .sx-lead { font-size:1.3rem } }`),
  },
};
