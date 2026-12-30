// Guards what the members branch took from main when the two were merged, so a later merge or edit can't quietly lose
// it: the Option A trip (incl. the way back from the Supplement Research Index and the Coming soon teasers) on home, the
// 8 calculators (9 until main retired the Creatine calculator, PR #9), the index and both teasers, with handoff.js a plain script in each page's <head>, and the teasers' own
// trip script; the Tiny V4 calculators block (byte for byte main's: the pinned md5, and origin/main's own block where
// this checkout has main's history) and the 1RM sprite; the home page's stylesheets and its three sections; the
// pinned Playwright (and the other exact test pins: axe-core, path-to-regexp); the vercel.json routes (the old-alias
// redirect first, the widened live-host rules until the launch flip removes them, the /habits redirects or Habits'
// launch /habits/demo ones, and 37 or 38 entries at the merge commit itself); and the weight tile icon (main's line icon). The page
// behaviour itself is checked in tests/site-trips.browser.js. Run: node tests/merge-guard.test.js
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
// git, quietly: its output, or null when the command fails (no git here, a missing commit or ref)
const git = (args) => { try { return execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (err) { return null; } };
const full = (git(["rev-parse", "--is-shallow-repository"]) || "").trim() === "false";

// The merge commit that brought main's hotfix into this branch (X2). Everything below must still hold after it.
const MERGE_SHA = "189a72dd403e51435396b37a8571494738c3c1a1";
// md5 of the lines from "// BEGIN Bodymath Tiny V4 calculators" to "// END ..." in assets/js/layout.js, as on main.
// Main changed the block in d272794e (2026-12-23: the Strength Standards calculator joined 1-Rep Max, so
// /strength-standards-calculator left the route list); before that it was d54635d284761115d63aa867ac0e597f.
// Main changed it in a323ccec (PR #9, 2026-12-21: the Creatine calculator retired, so /creatine-calculator
// left the route list); before that it was 7d815425510b22f030c4d04dd16df839. Main changed it earlier in e11ed971 (A17, PR #8, 2026-12-20: the footer Tiny holds one still frame with reduced
// motion, and his shadow sits under his feet); before that it was cb7ed71bc61516756a3abb10dcbecb0e, and before
// 6fc57b4 (2026-12-18, the Fiber Calculator joins the list and reuses the protein scene) 8eee9a939740385a91fb521b4103c31e.
const TINY_V4_MD5 = "8f5955bec35c023e77a70e1fb56abbbe";
// git blob id of the weight tile's icon. Decision D5 kept assets/icons/weight.png (blob 0e678230c25b09e16a92fc6fbcd8deb172986fc4);
// main replaced every tool icon with the line icon set (dc490043, PR #10, 2026-12-21) and deleted the PNGs, so this now
// pins main's assets/icons/weight.svg, and the home weight tile must use it.
const WEIGHT_ICON = "assets/icons/weight.svg", WEIGHT_ICON_BLOB = "9bca8cf169a69e6dcb47c51f70e2e093a38fcad9"; // main PR #24 (Dusk Ink icons), 2026-12-22
const LIVE_HOSTS = "(?:(?:www\\.)?bodymath\\.io|trainbloom-calculators\\.vercel\\.app)";
const HOSTS = ["www.bodymath.io", "bodymath.io", "trainbloom-calculators.vercel.app"];

console.log("- handoff.js (Option A)");
const handoff = read("assets/js/handoff.js").toString();
ok(/function sriHead\(/.test(handoff), "the trip knows the Coming soon teasers' header (sriHead)");
ok(/bm-a-sri/.test(handoff) && /st\.k === "sri"/.test(handoff), "the way back from a teaser sets bm-a-sri");
ok(/function sxParts\(/.test(handoff) && /k: sx\(\) \? "sx"/.test(handoff) && /function cardLook\(/.test(handoff), "the trip knows the Supplement Research Index (sxParts, bm-a-sx) and the tracker's card (cardLook)");
ok(/"bmHomeTrip", JSON\.stringify\(\{[^}]*y: window\.scrollY/.test(handoff), "the way back remembers how far home was scrolled");
// The pages the trip runs between: home, the 8 tools (Fiber included; Creatine retired in PR #9; Strength Standards joined
// 1-Rep Max and Where Do You Rank? arrived on main, 2026-12-23), the index and the two Coming soon teasers.
// handoff.js decides the trip before a page's first frame, so it must be a plain script in each page's <head>
// (site-trips times it too: bm-a-in within 300 ms).
const CALCS = ["calorie-calculator-tdee", "protein-calculator-1", "1-rep-max-calculator", "vo2-max-calculator", "where-do-you-rank",
  "muscle-gain-potential-calculator", "how-long-should-i-diet-calculator", "fiber-calculator"];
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
// The Tiny V4 block of a layout.js (BEGIN to END marker lines), or null when it isn't marked.
const tinyBlock = (text) => {
  const l = text.split("\n"), b = l.findIndex((x) => x.includes("// BEGIN Bodymath Tiny V4 calculators")), e = l.findIndex((x) => x.includes("// END Bodymath Tiny V4 calculators"));
  return b >= 0 && e > b ? l.slice(b, e + 1).join("\n") + "\n" : null;
};
const layoutText = read("assets/js/layout.js").toString(), layout = layoutText.split("\n"), block = tinyBlock(layoutText);
ok(block !== null, "the Tiny V4 calculators block is marked");
ok(block !== null && crypto.createHash("md5").update(block).digest("hex") === TINY_V4_MD5, "the Tiny V4 block matches the pinned md5 of main's block");
// and main's own block, where this checkout has main's history (the pin above goes stale when main changes the block)
const mainSha = full ? (git(["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]) || "").trim() : "";
const mainLayout = mainSha ? git(["show", mainSha + ":assets/js/layout.js"]) : null;
if (mainLayout !== null) ok(block !== null && block === tinyBlock(mainLayout), `the Tiny V4 block is byte for byte origin/main's (${mainSha.slice(0, 7)})`);
else console.log("  (no origin/main with full history in this checkout: the block is checked against the pinned md5 only)");
ok(layout.some((l) => l.includes("if (!s[0].animate || growing) return;")), "the home wordmark rise keeps its 'growing' guard");
ok(layout.some((l) => /class="dl"/.test(l)) && /deadlift-me\.png/.test(read("assets/css/site.css").toString()), "1RM keeps its own deadlift sprite");

console.log("- index.html");
const index = read("index.html").toString();
ok(/<link rel="stylesheet" href="\/supplement-research-index\/tile\.css">/.test(index), "home links the index tile stylesheet");
// The members stylesheet and script come through layout.js (only where accounts can be on, so the public site never
// downloads them): home asks for them with data-members on its layout.js tag. tests/page-weight.browser.js checks the
// behaviour (none on the public hosts, in before the first frame for a member).
const layoutSrc = layout.join("\n");
ok(/<script src="\/assets\/js\/layout\.js" data-members><\/script>/.test(index) && !/\/assets\/(css\/members\.css|js\/members\.js)/.test(index),
  "home gets the members stylesheet and script from layout.js (data-members), and links neither itself");
ok(/if \(window\.BM_ACCOUNTS_ON && ownTag && ownTag\.hasAttribute\("data-members"\)/.test(layoutSrc) &&
  /M_CSS = "\/assets\/css\/members\.css", M_JS = "\/assets\/js\/members\.js"/.test(layoutSrc), "layout.js loads the members stylesheet and script on data-members pages while accounts can be on");
ok(index.indexOf("/supplement-research-index/tile.css") < index.indexOf('/assets/js/layout.js" data-members'),
  "tile.css comes before members.css (added by layout.js after the head's stylesheets)");
ok(["g-nutrition\">Nutrition", "g-training\">Training", "g-soon\">Coming soon"].every((h) => index.includes('<h2 id="' + h + "</h2>")), "home has its three sections: Nutrition, Training, Coming soon");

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
// The 8 profile and tracker host rules keep the member pages off the three public hosts (main's widened host value)
// while accounts are off (layout.js ACCOUNTS_LIVE false): all 8 must be there. The launch flip (runbook Phase 7) turns
// accounts on and removes them; from then on any that remain must still carry the widened value, and gone passes.
const sw = layoutText.match(/\b(?:var|let|const)\s+ACCOUNTS_LIVE\s*=\s*(?:true|false)\s*;/g) || [];
ok(sw.length === 1, "layout.js has one accounts launch switch (ACCOUNTS_LIVE = true or false)");
const accountsLive = sw.length === 1 && /=\s*true/.test(sw[0]);
const memberRules = [].concat(v.redirects || [], v.rewrites || [], v.headers || []).filter((x) => /^\/(profile|trending-weight-tracker)(\/|$)/.test(x.source) && (x.has || []).some((h) => h.type === "host"));
if (!accountsLive) ok(memberRules.length === 8, `accounts off: the 8 profile and tracker host rules are there (${memberRules.length})`);
else console.log(`  (accounts on, after the launch flip: ${memberRules.length} of the 8 profile and tracker host rules left; gone passes)`);
ok(memberRules.every((x) => x.has.every((h) => h.type !== "host" || h.value === LIVE_HOSTS)), "each covers bodymath.io, www and the old alias");
// /habits on the three public hosts, in the strict route patterns (X1: "/habits/:path(.*)", which also covers the
// addresses ending in /). Until Habits' launch deploy, /habits and /habits/* redirect home; that deploy (H7, BM_XP_ON)
// removes those six (two per host), and /habits/demo and /habits/demo/* -> /habits/ stay (they are there before the
// launch too, on one rule for all three hosts). One of the two complete sets, the same on every host. A rule's host
// condition is matched the way Vercel applies it (an anchored regex), so the shared demo rules count on each host.
// tests/launch-switch.test.mjs section 4 checks the same rules against BM_XP_ON, address by address.
const hostHolds = (x, h) => (x.has || []).some((y) => y.type === "host") && (x.has || []).every((y) => y.type === "host" && new RegExp("^(?:" + y.value + ")$").test(h));
const habitsSet = (h) => (v.redirects || []).filter((x) => /^\/habits/.test(x.source) && hostHolds(x, h))
  .map((x) => x.source + " -> " + x.destination).sort().join(", ");
const DEMO = ["/habits/demo -> /habits/", "/habits/demo/:path(.*) -> /habits/"];
const BEFORE = ["/habits -> /", "/habits/:path(.*) -> /"].concat(DEMO).sort().join(", "), AFTER = DEMO.slice().sort().join(", ");
const habitsState = [BEFORE, AFTER].find((set) => habitsSet(HOSTS[0]) === set) || [BEFORE, AFTER].find((set) => HOSTS.some((h) => habitsSet(h) === set)) || null;
HOSTS.forEach((h) => {
  const got = habitsSet(h), what = habitsState === BEFORE ? `/habits and /habits/* redirect home, and /habits/demo and /habits/demo/* go to /habits/, on ${h}`
    : habitsState === AFTER ? `Habits' launch redirects (only /habits/demo and /habits/demo/* to /habits/) on ${h}`
    : `/habits and /habits/* redirect home (with /habits/demo and /habits/demo/* to /habits/), or only Habits' launch redirects (/habits/demo and /habits/demo/* to /habits/), on ${h}`;
  ok(habitsState !== null && got === habitsState, what + (got === habitsState ? "" : ` (found: ${got || "none"})`));
});
// The merge left 38 entries. Since then they only grew, except for the member rules the launch flip removes and the six
// /habits home redirects (two per public host, all there at the merge) that Habits' launch deploy removes.
const habitsGone = habitsState === AFTER ? 2 * HOSTS.length : 0;
const entries = ["headers", "rewrites", "redirects"].reduce((n, k) => n + (v[k] || []).length, 0), least = 38 - (accountsLive ? 8 - Math.min(8, memberRules.length) : 0) - habitsGone;
ok(entries >= least, `vercel.json keeps at least the ${least} entries it should have after the merge${accountsLive ? ", less the member rules the launch flip removed" : ""}${habitsGone ? ", less the " + habitsGone + " /habits home redirects Habits' launch removed" : ""} (${entries})`);

console.log("- assets");
const wicon = read(WEIGHT_ICON);
const blob = crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + wicon.length + "\0"), wicon])).digest("hex");
ok(blob === WEIGHT_ICON_BLOB, WEIGHT_ICON + " is the chosen icon (main's line icon)");
ok(/<a class="tile"[^>]*data-accounts[^>]*href="\/trending-weight-tracker\/"[^>]*>.*?<img class="ic" src="\/assets\/icons\/weight\.svg" alt="">/.test(index),
  "home's Trending Weight Tracker tile shows " + WEIGHT_ICON);

console.log("- history");
// The merge commit's own vercel.json: 37 entries, or 38 with the old-alias redirect as the first redirect (decision D2).
// Skipped only when the commit isn't in this checkout (a shallow CI clone); the history check below needs it in full ones.
if (git(["cat-file", "-e", MERGE_SHA + "^{commit}"]) !== null) {
  let mv = null; try { mv = JSON.parse(git(["show", MERGE_SHA + ":vercel.json"])); } catch (err) {}
  const n = mv ? ["headers", "rewrites", "redirects"].reduce((s, k) => s + (mv[k] || []).length, 0) : -1;
  const aliasAt = mv ? (mv.redirects || []).findIndex((x) => x.source === "/:path*" && (x.has || []).some((h) => h.type === "host" && h.value === "trainbloom-calculators.vercel.app")) : -1;
  ok(n === 37 || n === 38, `at the X2 merge commit ${MERGE_SHA.slice(0, 7)}, vercel.json has 37 entries, or 38 with the old-alias redirect (${mv ? n : "unreadable"})`);
  ok(n === 38 ? aliasAt === 0 : n === 37 && aliasAt === -1, `at the X2 merge commit, the old-alias redirect is the first redirect with 38 entries and absent with 37 (${mv ? n : "no"} entries, the alias ${aliasAt < 0 ? "absent" : "at redirect " + aliasAt})`);
} else console.log(`  skipped: the X2 merge commit ${MERGE_SHA.slice(0, 7)} is not in this checkout, so its vercel.json count (37 or 38) is not checked here`);
if (full) {
  ok(git(["merge-base", "--is-ancestor", MERGE_SHA, "HEAD"]) !== null, `the X2 merge commit ${MERGE_SHA.slice(0, 7)} is in this branch's history`);
} else console.log("  (shallow checkout: the merge commit check runs where the history is complete)");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
