#!/usr/bin/env node
// Builds what the public Supplement Research Index (/supplement-research-index/) reads, from the approved research here:
//   data/index.js      every supplement: name, study total, search words and its graded outcomes (no text)
//   data/<slug>.json   one supplement's full entry, fetched when it is opened
//   index.html         the first screen, between its two "first screen" marks, drawn by the page's own code (sx-view.js)
// Run: node tools/supplement-index/build-site.js           (add --check to only compare: tests/supplement-index.test.js)
// The comparison demo with the design's sample figures is separate and never deployed: site-demo/build.js.
const fs = require("fs"), path = require("path"), text = require("./site-text.js");
const T = __dirname, SITE = path.join(T, "../../supplement-research-index"), read = (f) => JSON.parse(fs.readFileSync(path.join(T, f), "utf8"));
const order = read("order.json"), counts = read("counts.json"), copy = read("site-copy.json");

const EFFECTS = ["none", "trivial", "small", "moderate", "large", "mixed", "too_little_research"], SAFE = ["Harm", "Caution", "Unclear", "Likely Safe", "Safe"];
const SHOWN = { Endurance: "Cardio Endurance" };      // "Endurance" beside "Muscle Endurance" left Tony asking why it was graded so low (2026-12-29)
const SAME = { "depression-symptoms": "depression" };      // one outcome that two researchers gave different ids
const rank = (r) => [r.type === "safety" ? 1 : 0, r.effect === "too_little_research" ? 1 : 0, "FABCD".indexOf(r.grade), -r.studies];
const byRank = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const short = (name) => name.replace(/\s*\(.*\)$/, "");
// How high a supplement stands on the index's graph: its three best benefits, each one its grade times the size of its effect.
// Three, so that one large, well proven benefit counts for more than a row of small ones. Blood and stool markers aren't benefits.
// Changing a weight or the number three moves the others about, but creatine came first with all eight sets that were tried (Dec 2026). A moderate effect counts 1.5 so that caffeine stands well below it.
const GRADE = { A: 3, B: 2, C: 1 }, SIZE = { large: 3, moderate: 1.5, small: 1, mixed: 0.5 }, MARKER = /^(A blood (test|marker)|A stress hormone|Measured in stool)/;
const strength = (rows) => rows.filter((r) => r.direction !== "worsens" && !MARKER.test(r.applies_to || "")).map((r) => (GRADE[r.grade] || 0) * (SIZE[r.effect] || 0)).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
const HIGH = 19.2, TOP = 18;      // the top of the graph, and the highest a dot is drawn, so its name stays inside. Only creatine reaches it.
// The graph shows some well-known supplements, the weak ones too, not all of them (Tony, 2026-12-29): the four with names, and these.
// In order of preference: the first 14 that sit clear of the names and of each other are drawn, so a new grade can't push a dot under a name.
const AROUND = ["fish-oil", "zinc", "probiotics", "multivitamin", "whey-protein", "iron", "vitamin-d", "glutamine", "apple-cider-vinegar", "collagen", "calcium", "l-theanine", "lions-mane", "turkesterone", "magnesium", "melatonin", "beta-alanine", "vitamin-c", "vitamin-b12", "curcumin", "berberine", "citrulline", "electrolytes", "coq10", "pre-workout", "greens-powder", "nac", "psyllium-husk", "beetroot", "taurine", "hmb", "tart-cherry", "rhodiola", "glucosamine", "maca", "tongkat-ali", "tribulus", "fenugreek", "elderberry", "cla", "biotin", "l-carnitine"];
// One entry per paper: the research names a paper once for every number taken from it.
const src = (list, not) => {
  const seen = {}, out = [];
  for (const s of list || []) {
    if (!s.doi && !s.pmid) throw new Error("a source without a link: " + s.title);
    const u = s.doi ? "https://doi.org/" + s.doi : "https://pubmed.ncbi.nlm.nih.gov/" + s.pmid + "/", say = text.funding(s.funding_or_coi);
    if ((not || []).some((o) => o.u === u)) continue;
    if (!seen[u]) out.push(seen[u] = { n: s.first_author + " " + s.year, t: s.title, y: s.type, u });
    if (say.f && !seen[u].c) seen[u].c = say.f;
    if (say.k && !seen[u].k) seen[u].k = say.k;
  }
  return out;
};

const part = (slug, name, o, keys) => Object.fromEntries(keys.map((k) => [k, text.line(slug + "/" + name + "/" + k, o[k])]));
const safety = {}, claims = {}, list = [], files = {};
for (const slug of order) {
  const d = read("data/" + slug + ".json"), words = copy[slug], n = counts.counts[slug] && counts.counts[slug].human_rcts;
  if (!words) throw new Error(slug + ": no text in site-copy.json");
  if (!Number.isInteger(n)) throw new Error(slug + ": no study total in counts.json");
  const rows = d.rows.map((r) => ({ ...r, id: SAME[r.id] || r.id, claim: SHOWN[r.claim] || r.claim })).sort(byRank);
  { const k = rows.findIndex((r) => r.id === "sleep-deprivation"), c = rows.findIndex((r) => r.id === "cognition"); if (k > c && c >= 0) rows.splice(c + 1, 0, rows.splice(k, 1)[0]); }      // told together (Tony, 2026-12-29)
  // "lead" in site-copy.json: of the outcomes that share the best grade, the one people take it for comes first.
  if (words.lead) { const top = rows.findIndex((r) => r.grade !== "F"), at = rows.findIndex((r) => r.id === words.lead); if (at < 0 || rows[at].type !== "benefit" || rows[at].grade !== rows[top].grade) throw new Error(slug + ": lead " + words.lead); rows.splice(top, 0, rows.splice(at, 1)[0]); }
  const good = rows.filter((r) => r.type === "benefit");
  for (const r of good) {
    if (!"ABCDF".includes(r.grade) || EFFECTS.indexOf(r.effect) < 0) throw new Error(slug + "/" + r.id + ": " + r.grade + ", " + r.effect);
    if (claims[r.id] && claims[r.id] !== r.claim) throw new Error(r.id + " has two names: " + claims[r.id] + ", " + r.claim);
    { const twin = Object.keys(claims).find((k) => k !== r.id && claims[k] === r.claim); if (twin) throw new Error(slug + ": " + r.claim + " is " + r.id + " here and " + twin + " elsewhere, which would list the goal twice"); }
    claims[r.id] = r.claim;
  }
  // The study total is one PubMed search per supplement (counts.json says how). It misses trials that don't name the
  // supplement in their title, so where we hold more trials than that for a single outcome, that number stands, as a floor.
  // The counts of different outcomes are never added up: they share trials.
  const most = Math.max(...good.map((r) => r.studies)), floor = most > n;
  const forms = d.forms.map((f) => f.form.replace(/\s*\(.*?\)/g, ""));
  if (!words.tag || !(words.tone >= 0 && words.tone < 5)) throw new Error(slug + ": no tag or tone in site-copy.json");
  list.push({ id: slug, name: short(d.name), t: words.tag, c: words.tone, n: floor ? most : n, ...(floor ? { f: 1 } : {}), h: Math.round(Math.min(TOP, strength(good)) / HIGH * 1000) / 1000, q: [...new Set([d.name, ...words.aliases])], fq: [...new Set(forms)], sq: d.rows.filter((r) => r.type === "safety").map((r) => safety[r.claim] || (safety[r.claim] = Object.keys(safety).length + 1) && safety[r.claim]).map((n) => n - 1),
    r: good.map((r) => [r.id, r.grade, EFFECTS.indexOf(r.effect), r.studies, (r.studies_min ? 1 : 0) + (r.direction === "worsens" ? 2 : r.direction === "neutral" ? 4 : 0), ...(r.applies_to ? [r.applies_to] : [])]) });
  files[slug] = { id: slug, line: words.summary, note: words.dose_note, updated: d.updated,
    rows: rows.map((r) => {
      const o = { id: r.id, claim: r.claim, type: r.type, effect: r.effect, direction: r.direction, studies: r.studies, grade: r.grade };
      if (r.type === "safety" && !SAFE.includes(r.grade)) throw new Error(slug + "/" + r.id + ": " + r.grade);
      if (r.studies_min) o.min = true;
      const at = slug + "/" + r.id + "/", say = (k, t) => text.line(at + k, t);
      for (const k of ["applies_to", "safety_label", "studies_basis", "participants", "grade_reason", "effect_number", "real_life", "dose", "duration", "plain_english", "counter_evidence"]) if (r[k] != null && r[k] !== "") { const t = typeof r[k] === "string" ? say(k, k === "counter_evidence" ? text.caveat(r[k], r.studies) : k === "studies_basis" ? text.basis(r[k]) : k === "effect_number" ? text.measured(r[k]) : r[k]) : r[k]; if (t !== "") o[k] = t; }
      o.groups = (r.groups || []).map((g) => ({ group: g.group, finding: g.finding })); o.s = src(r.sources); o.cs = src(r.counter_sources, o.s);
      return o;
    }),
    dosing: part(slug, "dosing", d.dosing, ["typical", "timing", "with_food"]),
    safety: part(slug, "safety", d.safety, ["upper_limit", "side_effects", "interactions", "talk_to_clinician_first"]),
    forms: d.forms.map((f, i) => ({ f: f.form, w: text.line(slug + "/forms/" + i, f.what_we_know), s: src(f.sources) })), myths: d.myths.map((m, i) => ({ c: m.claim, r: text.line(slug + "/myths/" + i, m.reality), s: src(m.sources) })) };
}
for (const id of AROUND) if (!list.some((d) => d.id === id)) throw new Error("the graph names " + id);
if (Math.max(...list.map((d) => d.h)) > 1) throw new Error("a supplement stands above the top of the graph: raise HIGH");
if (text.unused().length) throw new Error("site-text.json: nothing uses " + text.unused().join(", "));
const month = new Date(counts.searched + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const far = Math.max(...list.map((d) => d.n));
const X = { claims, safety: Object.keys(safety), list, plot: ["caffeine", "ashwagandha", "bcaas", "creatine"], searched: month,
  around: [], xScale: Math.round(276 / Math.max(3, Math.ceil(Math.log10(far) * 10) / 10) * 100) / 100 };

{
  const V = require(path.join(SITE, "sx-view.js"))(JSON.parse(JSON.stringify(X))), names = X.plot.map((id) => ({ ...V.homePoint(id), w: V.homeName(id) })), out = [];
  for (const id of AROUND) {
    const p = V.homePoint(id), r = p.r * 0.72 + 3;
    const under = names.some((n) => Math.hypot(n.x - p.x, n.y - p.y) < r + n.r + 7 || (Math.abs(n.x - p.x) < n.w / 2 + r && p.y + r > n.y - n.r - 33 && p.y - r < n.y - n.r - 1));
    if (!under && !out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < r + q.r * 0.72 + 3)) { out.push(p); X.around.push(id); }
    if (X.around.length === 14) break;
  }
  if (X.around.length < 12) throw new Error("the graph has room for only " + X.around.length + " unnamed dots");
}
// The list and the research files carry a stamp of their own contents in their address. A phone that kept yesterday's copy then asks for today's:
// an old list under a new page once cut the list from ten rows to five on the way back from Goals (Tony, 2026-12-29).
const stamp = require("crypto").createHash("sha256").update(JSON.stringify([X, files])).digest("hex").slice(0, 10); X.v = stamp;
const out = { "data/index.js": "// Built from tools/supplement-index/ by build-site.js: don't edit it here.\nwindow.SX_INDEX = " + JSON.stringify(X) + ";\n" };
for (const s of order) out["data/" + s + ".json"] = JSON.stringify(files[s]) + "\n";
const V = require(path.join(SITE, "sx-view.js"))(JSON.parse(JSON.stringify(X)));
const page = fs.readFileSync(path.join(SITE, "index.html"), "utf8"), MARK = /(<!-- first screen:[^>]*-->)[\s\S]*?(<!-- \/first screen -->)/;
if (!MARK.test(page)) throw new Error("index.html has lost its first-screen marks");
const LIST = /(<script src="\/supplement-research-index\/data\/index\.js)(?:\?v=\w+)?"/;
if (!LIST.test(page)) throw new Error("index.html has lost its link to data/index.js");
out["index.html"] = page.replace(LIST, (_, a) => a + "?v=" + stamp + '"').replace(MARK, (_, a, b) => a + V.home({ page: "index", q: "", mode: "supplements", topic: 0, plot: "creatine" }, true) + b);

const old = [];
for (const [f, text] of Object.entries(out)) {
  const p = path.join(SITE, f), was = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
  if (was === text) continue;
  old.push(f);
  if (!process.argv.includes("--check")) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
}
if (process.argv.includes("--check")) { if (old.length) { console.error("Out of date, run node tools/supplement-index/build-site.js: " + old.join(", ")); process.exit(1); } console.log("up to date"); }
else console.log(list.length + " supplements, " + Object.keys(claims).length + " outcomes, " + old.length + " files written; studies axis to " + far);
