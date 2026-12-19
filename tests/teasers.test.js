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
const tiles = [...home.matchAll(/<a class="tile[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
const at = (href) => tiles.indexOf(href);

check("both teaser pages exist", ["coming-soon/trending-weight-tracker/index.html", "coming-soon/habit-tracker/index.html"].every((p) => fs.existsSync(path.join(root, p))));
check("teaser tiles sit right before the Supplement Research Index, weight first",
  at("/coming-soon/trending-weight-tracker/") === at("/supplement-research-index/") - 2 &&
  at("/coming-soon/habit-tracker/") === at("/supplement-research-index/") - 1);
check("the real tracker tile is still there and still for accounts only", /<a class="tile" data-c="nutrition" data-accounts hidden href="\/trending-weight-tracker\/"/.test(home));

// The divider between live tools and Coming soon tiles needs every Coming soon tile marked, all of them last in the grid.
const tileTags = [...home.matchAll(/<a class="tile[^"]*"[^>]*>/g)].map((m) => m[0]);
const soonAt = tileTags.map((t, i) => (/\sdata-soon[\s>]/.test(t) ? i : -1)).filter((i) => i >= 0);
check("the three Coming soon tiles (and only they) are marked data-soon, last in the grid",
  soonAt.length === 3 && soonAt.join() === [tileTags.length - 3, tileTags.length - 2, tileTags.length - 1].join() &&
  tileTags.slice(-3).every((t) => /coming-soon|supplement-research-index/.test(t)));

const weightTile = home.match(/<a [^>]*data-preview-tile="trending-weight-tracker"[^>]*>/)[0];
const habitTile = home.match(/<a [^>]*data-preview-tile="habit-tracker"[^>]*>/)[0];
check("weight teaser: nutrition filter, guests only (testers keep the real tool)", /data-c="nutrition"/.test(weightTile) && /data-guests/.test(weightTile));
check("habit teaser: training filter, not marked data-guests in the page (members.js marks it for whoever gets the Habits tab)", /data-c="training"/.test(habitTile) && !/data-guests/.test(habitTile));
const membersJs = read("assets/js/members.js");
check("members.js hides the habit teaser by the Habits tab's rule (drawTabs) and gives it back when the member chrome goes (unshell)",
  /function drawTabs\(tab, habits\) \{\n\s*habitsTeaser\(habits\);/.test(membersJs) && /function unshell\(\) \{[^}]*habitsTeaser\(false\);/.test(membersJs));

// The same two visibility rules everywhere tiles are shown or hidden.
const rule = /data-accounts"\) && !window\.BM_ACCOUNTS_ON\) \|\| \(el\.hasAttribute\("data-guests"\) && !!window\.BM_ACCOUNTS_ON\)/;
check("home filter applies data-accounts and data-guests", rule.test(home));
check("handoff.js (filter restored on the way back) applies both", rule.test(read("assets/js/handoff.js")));
check("layout.js hides data-guests tiles while accounts are on", /querySelectorAll\("\[data-guests\]"\)[^\n]*el\.hidden = true/.test(read("assets/js/layout.js")));

check("home loads the teaser styles and script once", (home.match(/\/coming-soon\/tiles\.css/g) || []).length === 1 && (home.match(/\/coming-soon\/teaser-trip\.js/g) || []).length === 1);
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
