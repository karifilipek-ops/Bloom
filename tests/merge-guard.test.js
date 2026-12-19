// Guards what the members branch took from main when the two were merged, so a later merge or edit can't quietly lose
// it: the Option A trip (incl. the way back from the Supplement Research Index and the Coming soon teasers) on home, the
// 9 calculators, the index and both teasers, with handoff.js a plain script in each page's <head>, and the teasers' own
// trip script; the Tiny V4 calculators block (byte for byte, as main has it) and the 1RM sprite; the home page's
// stylesheets and "choose a tool" heading; the pinned Playwright (and the other exact test pins: axe-core,
// path-to-regexp); the vercel.json routes (the old-alias redirect first, the widened live-host rules, the /habits
// redirects); and the weight tile icon. The page behaviour itself is checked in tests/site-trips.browser.js.
// Run: node tests/merge-guard.test.js
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

// The merge commit that brought main's hotfix into this branch (X2). Everything below must still hold after it.
const MERGE_SHA = "189a72dd403e51435396b37a8571494738c3c1a1";
// md5 of the lines from "// BEGIN Bodymath Tiny V4 calculators" to "// END ..." in assets/js/layout.js, as on main.
// Main changed the block in 6fc57b4 (2026-12-18, the Fiber Calculator joins the list and reuses the protein scene);
// before that it was 8eee9a939740385a91fb521b4103c31e.
const TINY_V4_MD5 = "cb7ed71bc61516756a3abb10dcbecb0e";
// git blob id of assets/icons/weight.png (decision D5: keep this one).
const WEIGHT_PNG_BLOB = "0e678230c25b09e16a92fc6fbcd8deb172986fc4";
const LIVE_HOSTS = "(?:(?:www\\.)?bodymath\\.io|trainbloom-calculators\\.vercel\\.app)";

console.log("- handoff.js (Option A)");
const handoff = read("assets/js/handoff.js").toString();
ok(/function sriHead\(/.test(handoff), "the trip knows the Supplement Research Index header (sriHead)");
ok(/bm-a-sri/.test(handoff) && /st\.k === "sri"/.test(handoff), "the way back from the index sets bm-a-sri");
ok(/"bmHomeTrip"/.test(handoff) && /activeFilter\(\)/.test(handoff), "the way back remembers the home filter and scroll");
// The pages the trip runs between: home, the 9 calculators (Fiber included), the index and the two Coming soon teasers.
// handoff.js decides the trip before a page's first frame, so it must be a plain script in each page's <head>
// (site-trips times it too: bm-a-in within 300 ms).
const CALCS = ["calorie-calculator-tdee", "protein-calculator-1", "1-rep-max-calculator", "vo2-max-calculator", "strength-standards-calculator",
  "muscle-gain-potential-calculator", "creatine-calculator", "how-long-should-i-diet-calculator", "fiber-calculator"];
const page = (p) => read(p.replace(/^\//, "") + "index.html").toString();
["/", "/supplement-research-index/", "/coming-soon/habit-tracker/", "/coming-soon/trending-weight-tracker/"].concat(CALCS.map((s) => "/" + s + "/")).forEach((p) => {
  const html = page(p), tag = (html.match(/<script\b[^>]*\bsrc="\/assets\/js\/handoff\.js[^"]*"[^>]*>/) || [])[0];
  ok(!!tag, `${p} loads handoff.js`);
  ok(!!tag && html.indexOf(tag) < html.indexOf("</head>") && !/\s(async|defer)\b|\stype="module"/.test(tag), `${p} loads it in its <head> as a plain script (not async, deferred or a module)`);
});
// The teasers' own trip script: the filter, scroll and icon for browsers without page transitions.
["/", "/coming-soon/habit-tracker/", "/coming-soon/trending-weight-tracker/"].forEach((p) =>
  ok(/<script\b[^>]*\bsrc="\/coming-soon\/teaser-trip\.js(?:\?[^"]*)?"/.test(page(p)), `${p} loads coming-soon/teaser-trip.js`));

console.log("- layout.js (Tiny)");
const layout = read("assets/js/layout.js").toString().split("\n");
const b = layout.findIndex((l) => l.includes("// BEGIN Bodymath Tiny V4 calculators")), e = layout.findIndex((l) => l.includes("// END Bodymath Tiny V4 calculators"));
ok(b >= 0 && e > b, "the Tiny V4 calculators block is marked");
const block = layout.slice(b, e + 1).join("\n") + "\n";
ok(crypto.createHash("md5").update(block).digest("hex") === TINY_V4_MD5, "the Tiny V4 block is byte for byte main's");
ok(layout.some((l) => l.includes("if (!s[0].animate || growing) return;")), "the home wordmark rise keeps its 'growing' guard");
ok(layout.some((l) => /class="dl"/.test(l)) && /deadlift-me\.png/.test(read("assets/css/site.css").toString()), "1RM keeps its own deadlift sprite");

console.log("- index.html");
const index = read("index.html").toString();
ok(/<link rel="stylesheet" href="\/supplement-research-index\/tile\.css">/.test(index), "home links the index tile stylesheet");
ok(/<link rel="stylesheet" href="\/assets\/css\/members\.css[^"]*">/.test(index), "home links the members stylesheet");
ok(index.indexOf("/supplement-research-index/tile.css") < index.indexOf("/assets/css/members.css"), "tile.css comes before members.css");
ok(/<h2 id="pick">choose a tool<\/h2>/.test(index), 'home heading reads "choose a tool"');

console.log("- package.json and the lock");
const pkg = JSON.parse(read("package.json")), lock = JSON.parse(read("package-lock.json"));
ok((pkg.devDependencies || {}).playwright === "1.63.0", "playwright pinned to 1.63.0 in package.json");
ok(((lock.packages || {})["node_modules/playwright"] || {}).version === "1.63.0", "the lock resolves playwright 1.63.0");
ok(((lock.packages || {})[""] || {}).devDependencies && lock.packages[""].devDependencies.playwright === "1.63.0", "the lock's root entry agrees");
// The other test-only pins (exact versions, one root package.json): axe-core for accessibility scans and
// path-to-regexp for matching vercel.json route patterns the way Vercel does.
const TEST_PINS = { "axe-core": "4.14.1", "path-to-regexp": "6.3.0" };
Object.keys(TEST_PINS).forEach((d) => {
  ok((pkg.devDependencies || {})[d] === TEST_PINS[d], `${d} pinned to ${TEST_PINS[d]} in package.json`);
  ok(((lock.packages || {})["node_modules/" + d] || {}).version === TEST_PINS[d], `the lock resolves ${d} ${TEST_PINS[d]}`);
  ok((((lock.packages || {})[""] || {}).devDependencies || {})[d] === TEST_PINS[d], `the lock's root entry agrees on ${d}`);
});
// "test" keeps the members branch's own suite order; the suites the Habits merges added run after all of them.
const LEAD_SUITES = ["trend", "sb-errors", "muscle-map", "hosts", "merge-guard", "habits-logic", "fake-supabase-max-rows", "data-inventory", "teasers", "fiber",
  "fetch-all", "launch-config", "ops-env", "ops-config", "monitor-order", "ops-watch", "photos-api", "profile-static", "headers", "launch-runbook",
  "fake-supabase", "photos-coverage", "photos-unit", "redirects", "launch-switch"];
const HABITS_SUITES = ["habits-branding", "habits-vercel-config", "habits-launch-doc", "habits-errors", "habits-rls-probe", "habits-health", "deploy-ignore"];
const suites = [...String((pkg.scripts || {}).test || "").matchAll(/run-suite\.mjs (\S+)/g)].map((m) => m[1]);
const firstHabits = suites.findIndex((x) => HABITS_SUITES.includes(x));
ok(firstHabits >= 0 && suites.slice(firstHabits).every((x) => HABITS_SUITES.includes(x)) && HABITS_SUITES.every((x) => suites.includes(x)),
  "package.json \"test\": the Habits-added suites (" + HABITS_SUITES.join(", ") + ") all run, after every other suite");
const leadSeen = suites.filter((x) => LEAD_SUITES.includes(x));
ok(leadSeen.join() === LEAD_SUITES.join(), "package.json \"test\": the branch's own suites keep their order (" + leadSeen.join(", ") + ")");
Object.keys(pkg.dependencies || {}).forEach((d) => ok(!!(lock.packages || {})["node_modules/" + d], `the lock has the dependency ${d}`));

console.log("- vercel.json");
const v = JSON.parse(read("vercel.json"));
const r0 = (v.redirects || [])[0] || {};
ok(r0.source === "/:path(.*)" && r0.destination === "https://www.bodymath.io/:path" && r0.permanent === true &&
  JSON.stringify(r0.has) === JSON.stringify([{ type: "host", value: "trainbloom-calculators.vercel.app" }]), "the first redirect sends the old alias to www.bodymath.io");
const memberRules = [].concat(v.redirects || [], v.rewrites || [], v.headers || []).filter((x) => /^\/(profile|trending-weight-tracker)(\/|$)/.test(x.source) && (x.has || []).some((h) => h.type === "host"));
ok(memberRules.length === 8, `the 8 profile and tracker host rules are there (${memberRules.length})`);
ok(memberRules.every((x) => x.has.every((h) => h.type !== "host" || h.value === LIVE_HOSTS)), "each covers bodymath.io, www and the old alias");
const habits = (v.redirects || []).filter((x) => /^\/habits/.test(x.source));
["www.bodymath.io", "bodymath.io", "trainbloom-calculators.vercel.app"].forEach((h) =>
  ok(habits.filter((x) => (x.has || []).some((y) => y.type === "host" && y.value === h)).length === 2, `/habits and /habits/* redirect on ${h}`));
const entries = ["headers", "rewrites", "redirects"].reduce((n, k) => n + (v[k] || []).length, 0);
ok(entries >= 38, `vercel.json keeps at least the ${38} entries it had after the merge (${entries})`);

console.log("- assets");
const png = read("assets/icons/weight.png");
const blob = crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + png.length + "\0"), png])).digest("hex");
ok(blob === WEIGHT_PNG_BLOB, "assets/icons/weight.png is the chosen icon");

console.log("- history");
let full = false;
try { full = execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: ROOT }).toString().trim() === "false"; } catch (err) {}
if (full) {
  let anc = false; try { execFileSync("git", ["merge-base", "--is-ancestor", MERGE_SHA, "HEAD"], { cwd: ROOT }); anc = true; } catch (err) {}
  ok(anc, `the X2 merge commit ${MERGE_SHA.slice(0, 7)} is in this branch's history`);
} else console.log("  (shallow checkout: the merge commit check runs where the history is complete)");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
