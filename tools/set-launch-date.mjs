// Fills the launch date into the three legal pages, on launch day (docs/launch-runbook.md, Phase 7).
//   node tools/set-launch-date.mjs "January 5, 2027"
// The pages carry "TONY: ..." placeholders until then, and tests/launch-switch.test.mjs stays red while accounts are
// on and one is left, so the launch can't go out with a missing date. Cookieless analytics go live with the same
// deploy, so that line of the privacy page gets the same date.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = ["privacy/index.html", "terms/index.html", "consumer-health-data/index.html"];
const HOLES = [/TONY: effective date/g, /TONY: date the cookieless change went live/g];
const date = process.argv[2] || "";
const parsed = new Date(date + " 12:00 UTC");
const canon = isNaN(parsed) ? "" : parsed.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
if (!date || canon !== date) { console.error('Usage: node tools/set-launch-date.mjs "January 5, 2027" (a real date, written exactly like that)'); process.exit(1); }
let n = 0;
for (const p of PAGES) {
  const f = path.join(root, p), before = fs.readFileSync(f, "utf8");
  const after = HOLES.reduce((s, re) => s.replace(re, () => { n++; return date; }), before);
  if (/TONY:/.test(after)) { console.error(p + ": a TONY: placeholder this script doesn't know is left"); process.exit(1); }
  if (after !== before) fs.writeFileSync(f, after);
}
console.log(n ? n + " places now say " + date : "Nothing to fill in: the pages already have their dates.");
