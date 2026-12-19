// No user-facing test branding is left on Habits (H7), with no allow-list: the pattern below must find nothing in
// habits/ (the demo page included), assets/js, api or supabase/migrations once comments are taken out. Also checks the
// decided names: page titles, the manifest, the Home Screen title, the notification fallback title and the Test
// markers, which render only on the test site (staging).
//   node tests/habits/branding.test.js
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const FORBIDDEN = /test site|approved test|habits test|bodymath test|\(test\)|private test/i;
const TEXT = /\.(js|mjs|cjs|html|css|json|webmanifest|sql|txt|svg)$/;

function walk(dir, out) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) { if (p !== "assets/js/vendor" && e.name !== "node_modules") walk(p, out); }
    else if (TEXT.test(e.name)) out.push(p);
  }
  return out;
}
// Code without its comments, line numbers kept (block comments become blank lines).
function stripComments(src, file) {
  const blank = (m) => m.replace(/[^\n]/g, "");
  if (/\.sql$/.test(file)) return src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/--.*$/gm, "");
  let s = src;
  if (/\.(html|svg)$/.test(file)) s = s.replace(/<!--[\s\S]*?-->/g, blank);
  if (/\.(js|mjs|cjs|html|css)$/.test(file)) {
    s = s.replace(/\/\*[\s\S]*?\*\//g, blank);
    if (!/\.css$/.test(file)) s = s.replace(/(^|[\s;,(){}])\/\/.*$/gm, "$1");   // line comments ("https://" keeps its ':')
  }
  return s;
}

console.log("no test branding outside comments (habits/, assets/js, api, supabase/migrations; no allow-list)");
const files = ["habits", "assets/js", "api", "supabase/migrations"].flatMap((d) => walk(d, []));
ok(files.includes("habits/demo/index.html") && files.includes("assets/js/habits/app.js") && files.includes("api/_lib/habits.mjs") && files.some((f) => f.startsWith("supabase/migrations/")),
  "the scan covers the demo page, the app, the API and the migrations (" + files.length + " files)");
const hits = [];
for (const f of files) {
  stripComments(read(f), f).split("\n").forEach((line, i) => { if (FORBIDDEN.test(line)) hits.push(f + ":" + (i + 1) + ": " + line.trim().slice(0, 120)); });
}
ok(hits.length === 0, "no match for " + FORBIDDEN + (hits.length ? "\n        " + hits.join("\n        ") : ""));
// the stripper itself: a real string is still seen, a comment is not
ok(FORBIDDEN.test(stripComments('var t = "Bodymath Test";', "x.js")) && !FORBIDDEN.test(stripComments("var t = 1; // Bodymath Test", "x.js")) &&
  !FORBIDDEN.test(stripComments("<!-- Private test -->", "x.html")) && FORBIDDEN.test(stripComments("<title>Habits (test)</title>", "x.html")) &&
  FORBIDDEN.test(stripComments('var u = "https://x/" + "Habits (test)";', "x.js")), "the comment stripper keeps code and strings and drops only comments");
ok(!files.some((f) => /Bodymath Test|BM Test/.test(stripComments(read(f), f))), "'Bodymath Test' and 'BM Test' appear nowhere in client, API or migration code");

console.log("titles, manifest, Home Screen name and notifications");
const title = (f) => ((read(f).match(/<title>([^<]*)<\/title>/) || [])[1] || "");
ok(title("habits/index.html") === "Habits | Bodymath.io", "habits/index.html title: " + title("habits/index.html"));
ok(title("habits/demo/index.html") === "Habits demo | Bodymath.io", "habits/demo/index.html title: " + title("habits/demo/index.html"));
const man = JSON.parse(read("habits/manifest.webmanifest"));
ok(man.name === "Bodymath Habits" && man.short_name === "Habits" && man.description === "Track your fitness habits with Bodymath.", "manifest: name 'Bodymath Habits', short_name 'Habits', description '" + man.description + "'");
// D45-A: the installed app's scope is the whole site, so the member tabs (Profile, Weight, Home) stay inside it; the
// service worker itself stays scoped to /habits/ (sw.js is served from /habits/).
ok(man.scope === "/" && man.start_url === "/habits/?source=home-screen" && man.id === "/habits/",
  "manifest: scope '/', start_url '/habits/?source=home-screen', id '/habits/' (" + [man.scope, man.start_url, man.id].join(", ") + ")");
ok(!/test/i.test(man.name) && !/test/i.test(man.short_name), "manifest name and short_name have no 'Test'");
const apple = (read("habits/index.html").match(/<meta name="apple-mobile-web-app-title" content="([^"]*)">/) || [])[1];
ok(apple === "Habits", "apple-mobile-web-app-title: " + apple);
ok(/<meta name="robots" content="noindex, nofollow">/.test(read("habits/index.html")) && /<meta name="robots" content="noindex, nofollow">/.test(read("habits/demo/index.html")), "both pages stay noindex");
const sw = read("habits/sw.js");
ok(/var FALLBACK = \{ title: "Bodymath",/.test(sw), "the service worker's fallback notification title is 'Bodymath'");

console.log("Test markers render only on the test site");
const idx = read("habits/index.html");
const chips = idx.match(/<span class="hb-test"[^>]*>[^<]*<\/span>/g) || [];
ok(chips.length === 1 && /\sdata-staging-only(\s|>)/.test(chips[0]) && /\shidden(\s|>)/.test(chips[0]), "habits/index.html: the Test chip starts hidden and is marked staging-only: " + chips.join(" "));
const app = read("assets/js/habits/app.js");
ok(/chip\.hidden = !\(window\.BMAuth && window\.BMAuth\.staging\)/.test(app), "app.js shows the Test chip only when BMAuth.staging");
const mem = read("assets/js/members.js");
ok(/<span class="mb-testchip" hidden>Test<\/span>/.test(mem) && /chip\.hidden = !\(A && A\.staging\)/.test(mem), "members.js: the shared header's Test chip starts hidden and shell() shows it only when A.staging");
ok(/<span class="hb-test">Demo<\/span>/.test(read("habits/demo/index.html")), "the demo page keeps its Demo label");

console.log("privacy");
{
  // X6 / H10: the privacy draft covers Habits, and while push is off (Track A) it says reminders aren't on yet.
  const html = read("docs/drafts/privacy.html");
  const text = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&rsquo;/g, "\u2019").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&rarr;/g, "\u2192").replace(/&hellip;/g, "\u2026").replace(/\s+/g, " ");
  for (const t of ["Habits", "check", "time zone", "bm.habits.owner"]) ok(text.includes(t), "privacy draft mentions '" + t + "'");
  ok(/whether reminders are paused, and whether habit names may show on your Lock Screen/.test(text), "privacy draft keeps the reminders_paused / show_names inventory line");
  const pushShips = false;   // Track B (D10-B) flips this and rewords the four lines below
  ok(pushShips || [
    "Reminders aren\u2019t switched on yet. When they are, and you turn them on for a device:",
    "push services , only once reminders are switched on",
    "(a random id for this device, once reminders are on)",
    "Reminder delivery log: 30 days (once reminders are on)."
  ].every((t) => text.includes(t)), "privacy draft says reminders aren't switched on yet, and qualifies the push services, installation id and delivery log");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
