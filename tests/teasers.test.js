// Coming soon teasers (/coming-soon/): the home tiles, their order and who sees them.
// Run: node tests/teasers.test.js
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name); }
}

const home = read("index.html");
const group = (id) => home.slice(home.indexOf('aria-labelledby="' + id + '"'), home.indexOf("</section>", home.indexOf('aria-labelledby="' + id + '"')));
const links = (id) => [...group(id).matchAll(/<a class="(tile|soon)[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1] + " " + m[2]).join(" | ");

check("both teaser pages exist", ["coming-soon/trending-weight-tracker/index.html", "coming-soon/habit-tracker/index.html"].every((p) => fs.existsSync(path.join(root, p))));
check("Nutrition: its tiles, in order", links("g-nutrition") === "tile /calorie-calculator-tdee/ | tile /protein-calculator-1/ | tile /supplement-research-index/ | tile /fiber-calculator/ | tile /trending-weight-tracker/ | tile /how-long-should-i-diet-calculator/");
check("the last Nutrition tile keeps its words apart on one line, alone in its row while the tracker is hidden", /How Long Should <br>You Diet\?/.test(home));
check("Training: its tiles, in order", links("g-training") === "tile /1-rep-max-calculator/ | tile /vo2-max-calculator/ | tile /where-do-you-rank/ | tile /muscle-gain-potential-calculator/");
check("Coming soon: two rows, weight first, and every tool is in one of the three sections",
  links("g-soon") === "soon /coming-soon/trending-weight-tracker/ | soon /coming-soon/habit-tracker/" && (home.match(/<a class="(tile|soon)/g) || []).length === 12);
check("the real tracker tile is still there and still for accounts only", /<a class="tile" data-accounts hidden href="\/trending-weight-tracker\/"/.test(home));

const weightTile = home.match(/<a [^>]*data-preview-tile="trending-weight-tracker"[^>]*>/)[0];
const habitTile = home.match(/<a [^>]*data-preview-tile="habit-tracker"[^>]*>/)[0];
check("weight teaser: guests only (testers keep the real tool)", /data-guests/.test(weightTile));
check("habit teaser: not marked data-guests in the page (members.js marks it for whoever gets the Habits tab)", !/data-guests/.test(habitTile));
const membersJs = read("assets/js/members.js");
check("members.js hides the habit teaser by the Habits tab's rule (drawTabs) and gives it back when the member chrome goes (unshell)",
  /function drawTabs\(tab, habits\) \{\n\s*habitsTeaser\(habits\);/.test(membersJs) && /function unshell\(\) \{[^}]*habitsTeaser\(false\);/.test(membersJs));

check("layout.js hides data-guests tiles while accounts are on", /querySelectorAll\("\[data-guests\]"\)[^\n]*el\.hidden = true/.test(read("assets/js/layout.js")));

check("layout.js shows data-accounts tiles while accounts are on", /querySelectorAll\("\[data-accounts\]"\)[^\n]*el\.hidden = false/.test(read("assets/js/layout.js")));
check("home loads the teaser script once", (home.match(/\/coming-soon\/teaser-trip\.js/g) || []).length === 1);
for (const t of ["trending-weight-tracker", "habit-tracker"]) {
  const page = read("coming-soon/" + t + "/index.html");
  check(t + ": takes the shared home trip (data-sri-page, .sri-surface, handoff.js) and one sky", /data-sri-page/.test(page) && /class="sri-surface"/.test(page) && /\/assets\/js\/handoff\.js/.test(page) && (page.match(/sri-sky\.js/g) || []).length === 1);
  const scripts = [...page.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).sort().join(" ");
  check(t + ": only the trip, fallback, sky and error-monitor scripts (no account, calculator or data logic)", scripts === "/assets/js/handoff.js /assets/js/monitor.js /coming-soon/teaser-trip.js /supplement-research-index/sri-sky.js");
}
const weight = read("coming-soon/trending-weight-tracker/index.html");
check("weight teaser keeps all six WHAT IT DOES rows", (weight.match(/<li>/g) || []).length === 6);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
