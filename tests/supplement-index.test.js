// The Supplement Research Index: what the page reads is what the approved research says, and nothing on it is made up.
// Run: node tests/supplement-index.test.js
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const root = path.join(__dirname, ".."), read = (p) => fs.readFileSync(path.join(root, p), "utf8"), json = (p) => JSON.parse(read(p));
let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) { passed++; console.log("  ok   " + name); } else { failed++; console.log("  FAIL " + name); } };

let synced = true; try { execFileSync("node", [path.join(root, "tools/supplement-index/build-site.js"), "--check"], { stdio: "pipe" }); } catch (e) { synced = false; console.log(String(e.stderr)); }
check("the page's data and first screen match the research (else run tools/supplement-index/build-site.js)", synced);

const X = JSON.parse(read("supplement-research-index/data/index.js").replace(/^[\s\S]*?window\.SX_INDEX = /, "").replace(/;\s*$/, ""));
const order = json("tools/supplement-index/order.json"), counts = json("tools/supplement-index/counts.json").counts;
check("every approved supplement is listed once, in order", X.list.map((d) => d.id).join() === order.join());
check("nothing from the design's sample data is on the page", !X.demo && !X.context && !/site-demo|"question"/.test(read("supplement-research-index/index.html") + read("supplement-research-index/data/index.js")));
const V = require("../supplement-research-index/sx-view.js")(X);
let grades = true, totals = true, links = true, both = true, home = V.home({ page: "index", q: "", mode: "supplements", topic: 0, plot: "creatine" }, false);
for (const d of X.list) {
  const src = json("tools/supplement-index/data/" + d.id + ".json"), page = json("supplement-research-index/data/" + d.id + ".json"), good = src.rows.filter((r) => r.type === "benefit"), best = Math.max(...good.map((r) => r.studies));
  if (page.rows.map((r) => r.claim + r.grade + r.effect + r.studies).sort().join() !== src.rows.map((r) => (r.claim === "Endurance" ? "Cardio Endurance" : r.claim) + r.grade + r.effect + r.studies).sort().join()) grades = false;
  // supported outcomes: benefits graded A or B, never a safety question or a B that points no way (fish oil and LDL, where the number goes up)
  const t = V.stats(d.id); if (t.backed !== good.filter((r) => /[AB]/.test(r.grade) && r.direction !== "neutral").length || t.total !== good.length) both = false;
  if (d.n !== Math.max(counts[d.id].human_rcts, best) || !!d.f !== best > counts[d.id].human_rcts) totals = false;
  for (const r of page.rows) for (const s of r.s.concat(r.cs)) if (!/^https:\/\/(doi\.org\/10\.|pubmed\.ncbi\.nlm\.nih\.gov\/\d)/.test(s.u)) links = false;
}
check("every grade, effect and study count is the researched one", grades);
check("study totals: the PubMed count, or the largest single outcome as a floor; outcomes are never added up", totals);
check("supported outcomes count A and B benefits only, without the safety questions", both);
check("every source links to its DOI or PubMed page", links);
check("the first five are Creatine, Magnesium, Vitamin D, BCAAs and Fish Oil", (home.match(/data-do="open:([a-z0-9-]+)"/g) || []).filter((s) => !/creatine/.test(s)).length >= 4 && X.list.slice(0, 5).map((d) => d.name).join() === "Creatine,Magnesium,Vitamin D,BCAAs,Fish Oil");
check("every row has its abbreviation", X.list.every((d) => d.t && d.t.length <= 6 && d.c >= 0 && d.c < 5) && new Set(X.list.map((d) => d.t)).size === X.list.length);
const words = JSON.stringify(json("tools/supplement-index/site-copy.json")) + home;
check("no \"(lab)\" and no menopause note", !/\(lab\)|past menopause/i.test(words) && order.every((s) => !/\(lab\)|mostly women past menopause/i.test(read("supplement-research-index/data/" + s + ".json"))));

// The researchers' notes to each other stay in the research (tools/supplement-index/site-text.js), and a paper is listed once.
const NOTES = /counted_trials|after searching|before publishing|publisher file|\bSearche[sd]:|marked split|OpenAlex(?!\.org)|\bScite\b|\bPMID\b|\bDOI\b(?! 10\.)|this row|the row above|\bundefined\b/i, STATS = /\bSMD\b|\bCI\b|\bRR \d|\bOR \d|I²|\bp ?[=<] ?0|HOMA-IR|\bNCT\d/;
const bad = [], twice = [];
for (const s of order) {
  const d = json("supplement-research-index/data/" + s + ".json");
  (function go(o, at) { if (typeof o === "string") { if (!/\/[tun]$/.test(at) && NOTES.test(o)) bad.push(at); } else if (o && typeof o === "object") for (const k in o) go(o[k], at + "/" + k); })(d, s);
  for (const r of d.rows) { for (const k of ["plain_english", "real_life", "grade_reason", "counter_evidence"]) if (STATS.test(r[k] || "")) bad.push(s + "/" + r.id + "/" + k); const u = r.s.concat(r.cs).map((x) => x.u); if (new Set(u).size !== u.length) twice.push(s + "/" + r.id); }
}
check("no research notes or bare statistics in what visitors read first" + (bad.length ? ": " + bad.slice(0, 8).join(", ") : ""), !bad.length);
{ // carbs and glycerol once had their own ids for Muscle Strength and Sprint Performance, so those goals were listed three times (2026-12-31)
  const ids = {}; for (const s of order) for (const r of json("supplement-research-index/data/" + s + ".json").rows) (ids[r.claim] = ids[r.claim] || new Set()).add(r.id);
  const split = Object.keys(ids).filter((c) => ids[c].size > 1); check("no goal is listed twice" + (split.length ? ": " + split.join(", ") : ""), !split.length); }
check("no paper is listed twice for one outcome" + (twice.length ? ": " + twice.slice(0, 5).join(", ") : ""), !twice.length);
const view = require("../supplement-research-index/sx-view.js")(X), found = (q, re) => [...view.directory(q, "both").matchAll(re || /data-do="open:([a-z0-9-]+)"/g)].map((m) => m[1]), worries = (q) => found(q, /data-do="open:([a-z0-9-]+):safety"[^>]*>[\s\S]*?sx-dir-count">Safety</g);
check("search: goals come before safety questions, and both spellings of pre-workout find the same", (() => { const h = view.directory("muscle", "both"); return h.indexOf("goal:muscle-strength") < h.indexOf(":safety") && found("pre workout").join() === found("preworkout").join() && found("preworkout")[0] === "pre-workout"; })());
check("a supplement opens on what people take it for", Object.entries({ elderberry: "cold-duration", "tongkat-ali": "erectile-function", "whey-protein": "muscle-mass", melatonin: "jet-lag", collagen: "skin-aging", bcaas: "muscle-damage", caffeine: "endurance", iron: "iron-levels", creatine: "muscle-strength" }).every(([id, claim]) => view.firstRow(JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../supplement-research-index/data/" + id + ".json"), "utf8")), "").id === claim));
{ // Tony's corrections to creatine, 2026-12-29 and 2026-12-30: a later check of the research must not move them back
  const rows = json("supplement-research-index/data/creatine.json").rows, says = (id) => { const r = rows.find((x) => x.id === id); return r && r.grade + " " + view.effect(r); };
  for (const [id, want] of [["body-fat", "B Small decrease"], ["muscle-endurance", "B Small increase"], ["power-output", "A Large increase"], ["sprint-performance", "B Moderate improvement"], ["sleep-deprivation", "A Moderate improvement"], ["cognition", "C Small improvement"], ["depression", "A Moderate improvement"]]) check("creatine " + id + ": " + want, says(id) === want);
}
{ // and to caffeine, 2026-12-30
  const rows = json("supplement-research-index/data/caffeine.json").rows;
  for (const id of ["endurance", "alertness"]) check("caffeine " + id + ": A, moderate", rows.some((r) => r.id === id && r.grade === "A" && r.effect === "moderate"));
}
// Protein Powder became whey, casein and plant-based protein: its answers stay on file, and its old address finds the three.
const RETIRED = ["protein-powder"], three = "whey-protein,casein-protein,plant-protein";
check("Protein Powder is three entries now, and a search for it finds them", !order.includes("protein-powder") && !fs.existsSync(path.join(root, "supplement-research-index/data/protein-powder.json")) && found("protein powder").slice(0, 3).join() === three && order.length === 99);
{ // the grades Tony matched to Examine, 2026-12-30, and the two Tony kept
  const wrong = json("tools/supplement-index/examine-matched.json").filter((m) => !RETIRED.includes(m.slug)).filter((m) => { const r = json("supplement-research-index/data/" + m.slug + ".json").rows.find((r) => r.id === m.id); return !r || r.grade !== m.grade || r.effect !== m.effect; });
  for (const [s, id, g] of [["bcaas", "endurance", "D"], ["vitamin-d", "period-pain", "B"]]) check(s + " " + id + " stays a " + g, json("supplement-research-index/data/" + s + ".json").rows.some((r) => r.id === id && r.grade === g));
  check("the grades matched to Examine: " + wrong.map((m) => m.slug + "/" + m.id).join(", "), !wrong.length);
}
{ // Tony's 310 answers in the grade review, 2026-12-30: what was changed and what was kept, letter and size
  const all = json("tools/supplement-index/grade-review.json"), wrong = all.filter((m) => !RETIRED.includes(m.slug)).filter((m) => { const r = json("supplement-research-index/data/" + m.slug + ".json").rows.find((r) => r.id === m.id); return !r || r.grade !== m.grade || r.effect !== m.effect; });
  check("Tony's grade review, all 310 answers: " + wrong.slice(0, 8).map((m) => m.slug + "/" + m.id).join(", "), all.length === 310 && !wrong.length);
}
{ // Tony's answers in the grade review of the 38 added supplements, 2026-12-31: 124 changed and 69 kept, letter and size
  const all = json("tools/supplement-index/grade-review-38.json"), wrong = all.filter((m) => { const r = json("supplement-research-index/data/" + m.slug + ".json").rows.find((r) => r.id === m.id); return !r || r.grade !== m.grade || r.effect !== m.effect; });
  check("Tony's grade review of the 38, all 193 answers: " + wrong.slice(0, 8).map((m) => m.slug + "/" + m.id).join(", "), all.length === 193 && !wrong.length);
}
{ // the index's graph: 15 to 20 dots, spread out, each where its own numbers put it
  const ids = X.plot.concat(X.around), at = ids.map((id) => ({ id, ...view.homePoint(id) })), high = (id) => X.list.find((d) => d.id === id).h;
  check("graph: 15 to 20 supplements, none twice", ids.length >= 15 && ids.length <= 20 && new Set(ids).size === ids.length);
  check("graph: nothing stands above creatine, and caffeine is well below it", X.list.every((d) => d.h <= high("creatine")) && high("caffeine") < .7 * high("creatine") && X.list.every((d) => d.h >= 0 && d.h <= 1));
  const near = []; at.forEach((a, i) => at.slice(i + 1).forEach((b) => { if (Math.hypot(a.x - b.x, a.y - b.y) < (X.plot.includes(a.id) ? a.r : a.r * .72) + (X.plot.includes(b.id) ? b.r : b.r * .72)) near.push(a.id + "+" + b.id); }));
  check("graph: no dot on another, few on the bottom line " + near, !near.length && at.filter((p) => p.y > 170).length <= 2);
  const box = [...view.homeGraph("creatine").matchAll(/class="sx-sample[^>]*translate\(([\d.]+),([\d.]+)\)[\s\S]*?sx-tag" transform="translate\((-?[\d.]+) (-?[\d.]+)\)[\s\S]*?sx-plot-name"[^>]*width="([\d.]+)"/g)].map((m) => { const x = +m[1] + +m[3], y = +m[2] + +m[4]; return { x, y, r: x + +m[5] }; });
  check("graph: the four names keep clear of each other, boxed or not", box.length === 4 && box.every((a, i) => a.x > 46 && box.slice(i + 1).every((b) => a.r <= b.x || b.r <= a.x || Math.abs(a.y - b.y) >= 24)));
  check("graph: no count of supplements under it", !/\d+ supplements/.test(view.homePlot("creatine")));
}
check("search: a worry finds the supplements with that safety question, and says that is what it is", worries("hair loss").join() === "creatine" && worries("creatine hair").join() === "creatine" && worries("kidneys").includes("creatine") && worries("acne").includes("whey-protein") && worries("sleep").join() === "pre-workout" && !worries("creatine").length);
check("search: a word finds what begins with it, not what contains it", found("fish").join() === "fish-oil" && !found("sleep").length && !found("testosterone").length && found("caffiene")[0] === "caffeine" && found("vitc")[0] === "vitamin-c" && found("omega 3")[0] === "fish-oil" && found("5htp")[0] === "5-htp" && found("melatonin sleep").join() === "melatonin");

{ // a first-time visitor typed these and got nothing, or got Yohimbine for "burn fat" and Tribulus for "testosterone booster" (2026-12-29)
  const first = (q) => (view.directory(q, "both").match(/data-do="([^"]+)"/) || [])[1];
  const asked = { "burn fat": "goal:body-fat", "fat burner": "goal:body-fat", "lose belly fat": "goal:body-fat", "testosterone booster": "goal:testosterone", "best for sleep": "goal:sleep-quality", "what helps with sleep": "goal:sleep-quality", "get stronger": "goal:muscle-strength", immunity: "goal:cold-duration", "immune system": "goal:cold-duration", knees: "goal:joint-pain", "brain fog": "goal:cognition", "magnesium for sleep": "open:magnesium", "electrolytes for cramps": "open:electrolytes", "vitamin d for bones": "open:vitamin-d", "omega 3 for heart": "open:fish-oil", "is creatine safe": "open:creatine" };
  const off = Object.keys(asked).filter((q) => first(q) !== asked[q]);
  check("search: everyday wording finds the goal or the supplement" + (off.length ? ": " + off.map((q) => q + " -> " + first(q)).join(", ") : ""), !off.length);
  check("search: \"vitamins\" lists the vitamins, and no benefit is promised where nothing was reviewed", ["vitamin-d", "vitamin-c", "vitamin-b12", "multivitamin"].every((id) => found("vitamins").includes(id)) && !first("hangover"));
  check("a mouse over a panel never underlines all of its text", !/[^n]\.sx-guide:hover/.test(read("supplement-research-index/sx.css")));
  // one grade a supplement: the middle of its three best, worked out here again from the research files
  const wrong = X.list.filter((d) => { const g = json("supplement-research-index/data/" + d.id + ".json").rows.filter((r) => r.type === "benefit").map((r) => r.grade).sort().slice(0, 3), want = g[Math.min(1, g.length - 1)], row = (view.directory("", "supplements").match(new RegExp('data-do="open:' + d.id + '"[\\s\\S]*?</button>')) || [""])[0]; return !row.includes('aria-label="Overall grade ' + want + '"') || !/sx-dir-n">[\d,]+\+? stud(y|ies)</.test(row); });
  check("every supplement in the list shows its study count and the middle one of its three best grades" + (wrong.length ? ": " + wrong.map((d) => d.id).join(", ") : ""), !wrong.length);
  check("nothing visitors read calls the grades a draft", !/draft (grade|research)/i.test(["guide", "indexinfo"].map((kind) => view.sheet({ kind }, { page: "index", mode: "supplements" }).body).join("") + home + read("supplement-research-index/index.html")));
}

console.log("\n" + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
