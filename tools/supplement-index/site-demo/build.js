#!/usr/bin/env node
// A local copy of the Supplement Research Index filled with the approved design's own sample figures (fixture.json), to lay
// beside the design's screens. None of it is research to publish: the dots marked as samples are invented for layout, and the
// five entries are the pilot's older grades. tools/ never deploys (.vercelignore), and nothing on the site reads this folder.
//   node tools/supplement-index/site-demo/build.js, then serve the repo and open /tools/supplement-index/site-demo/?frame=<screen>
// The 32 screens are the design's: index, expanded, search, empty, pending, selected... (fixture.json, "scenes").
const fs = require("fs"), path = require("path"), HERE = __dirname, SITE = path.join(HERE, "../../../supplement-research-index");
const F = JSON.parse(fs.readFileSync(path.join(HERE, "fixture.json"), "utf8"));
const COPY = JSON.parse(fs.readFileSync(path.join(HERE, "../site-copy.json"), "utf8")), tag = (id, i) => COPY[id] ? { t: COPY[id].tag, c: COPY[id].tone } : { t: id.slice(0, 4), c: i % 5 };      // (the design's list has names the real one hasn't)
const EFFECTS = ["none", "trivial", "small", "moderate", "large", "mixed", "too_little_research"], claims = {};
const list = F.pilot.map((d, i) => {
  const rows = d.rows.filter((r) => r.type === "benefit"); rows.forEach((r) => { claims[r.id] = r.claim; });
  fs.mkdirSync(path.join(HERE, "data"), { recursive: true });
  const row = (r) => ({ ...r, min: r.studies_min });
  fs.writeFileSync(path.join(HERE, "data", d.id + ".json"), JSON.stringify({ ...d, line: F.desc[d.id], note: F.notes[d.id], rows: d.rows.map(row) }));
  return { id: d.id, name: d.name, ...tag(d.id, i), n: d.trials, q: [...d.forms.map((f) => f.f), ...(d.terms || [])], r: rows.map((r) => [r.id, r.grade, EFFECTS.indexOf(r.effect), r.studies, (r.studies_min ? 1 : 0) + (r.direction === "worsens" ? 2 : 0)]) };
}).concat(F.upcoming.map((d, i) => ({ id: d.id, name: d.name, ...tag(d.id, i), q: d.terms, question: d.question })));
const X = { claims, list, plot: ["caffeine", "ashwagandha", "bcaas", "creatine"], first: 5, xScale: 92, demo: Object.fromEntries(Object.entries(F.plotDemo).map(([k, t]) => [k, { ...t, high: t.backed / 6 }])), context: F.context };
const open = `<script>
/* the screen asked for, handed to the page the way a reload would */
var SX_DATA = "/tools/supplement-index/site-demo/data/", scene = ${JSON.stringify(F.scenes)}.find(function (s) { return s.key === new URLSearchParams(location.search).get("frame"); });
if (scene) {
  var d = scene.dlg, rows = scene.id && ${JSON.stringify(Object.fromEntries(F.pilot.map((d) => [d.id, d.rows.filter((r) => r.type === "benefit").map((r) => r.id)])))}[scene.id];
  history.replaceState({ sx: scene.id ? "profile" : "index", y: 0, at: "", depth: 0, up: -1,
    index: { q: scene.q || "", mode: scene.topic === undefined ? "supplements" : "goals", more: scene.more || 0, topic: scene.topic || 0, plot: scene.pin || "creatine" },
    profile: scene.id ? { id: scene.id, part: scene.part || "effects", focus: scene.row || rows[0], claim: scene.row || "" } : null,
    sheet: d ? { kind: d[0], id: d[1], sub: d[2] } : null }, "", scene.id ? "#" + scene.id : location.pathname + location.search);
}</script>`;
const after = `<script>
window.sxReady.then(function () {
  if (scene && scene.expand) document.querySelector("#sx-profile details").open = true;
  if (scene && scene.scroll) { var t = document.querySelector(scene.scroll === "results" ? "#sx-data" : "#sx-dir").getBoundingClientRect(); window.scrollBy(0, scene.scroll === "end" ? t.bottom - innerHeight + 12 : t.top - 12); }
  document.documentElement.dataset.ready = "true";
});</script>`;
const page = fs.readFileSync(path.join(SITE, "index.html"), "utf8").replace("</title>", "</title><meta name=\"robots\" content=\"noindex\">")
  .replace(/(<!-- first screen:[^>]*-->)[\s\S]*?(<!-- \/first screen -->)/, "").replace(/<script src="\/supplement-research-index\/data\/index\.js[^"]*"><\/script>/, () => "<script>window.SX_INDEX = " + JSON.stringify(X) + ";</script>")
  .replace(/<script src="\/supplement-research-index\/sx-view.js"/, (m) => open + "\n  " + m).replace("</body>", after + "\n</body>");
fs.writeFileSync(path.join(HERE, "index.html"), page); console.log("demo: " + F.scenes.length + " screens");
