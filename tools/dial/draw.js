// Draws each calculator's rulers into its HTML as they stand before anything is touched, so they are on the page before any script has run
// (page trips measure it then). Run after changing dial.js's drawing or dial-fields.js:   node tools/dial/draw.js
// node tools/dial/draw.js check   says whether the pages are up to date and writes nothing (npm test does this).
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, "../..");
const Dial = require(path.join(ROOT, "assets/js/dial.js")), Fields = require(path.join(ROOT, "assets/js/dial-fields.js"));
const PAGES = {
  "1-rep-max-calculator": { "set-dial": { ...Fields.state("set", false, NaN), reps: 5, repsSet: false }, "bw-dial": Fields.state("body"), "age-dial": Fields.state("age") },
  "muscle-gain-potential-calculator": { "height-dial": Fields.state("height"), "wrist-dial": Fields.state("wrist"), "ankle-dial": Fields.state("ankle"), "tbf-dial": Fields.state("fat", false, 10), "years-dial": Fields.state("years") },
};
const stale = [], check = process.argv[2] === "check";
for (const [page, dials] of Object.entries(PAGES)) {
  const file = path.join(ROOT, page, "index.html"), was = fs.readFileSync(file, "utf8"); let now = was;
  for (const [id, s] of Object.entries(dials)) {
    const spot = new RegExp(`(<div class="dial[^"]*" id="${id}"[^>]*>)(?:<svg .*?</svg>)?(</div>)`);
    if (!spot.test(now)) throw new Error(page + ": no place for " + id);
    now = now.replace(spot, (all, open, close) => open + Dial.still(s) + close);
  }
  if (now !== was) { stale.push(page); if (!check) fs.writeFileSync(file, now); }
}
if (check && stale.length) { console.log("dial drawings: out of date in " + stale.join(", ") + ". Run node tools/dial/draw.js"); process.exit(1); }
console.log("dial drawings: " + (stale.length ? "drawn in " + stale.join(", ") : "up to date"));
