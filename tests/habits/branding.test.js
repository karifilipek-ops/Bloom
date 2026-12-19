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

console.log("privacy draft: deleting one habit and downloading habit data (H10)");
{
  const draft = read("docs/drafts/privacy.html").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&rarr;/g, "\u2192").replace(/\s+/g, " ");
  for (const t of ["One habit: open it, tap Edit, then Delete habit. This removes its history and the XP it earned.",
    "Download your habit data as CSV files from Habits \u2192 Progress."]) ok(draft.includes(t), "privacy draft says '" + t + "'");
}

console.log("the offline shell (H8): habits/sw.js caches exactly what habits/offline.html needs");
const shellSrc = (sw.match(/var SHELL = \[([\s\S]*?)\];/) || [])[1] || "";
const SHELL = (shellSrc.match(/"[^"]+"/g) || []).map((x) => JSON.parse(x));
ok(SHELL.length > 0 && new Set(SHELL).size === SHELL.length && SHELL.every((u) => /^\/[^?#]*$/.test(u)), "sw.js SHELL is a list of distinct same-origin paths without queries (" + SHELL.length + ")");
ok(/var SHELL_CACHE = "bm-habits-shell-v\d+";/.test(sw), "the shell cache is named bm-habits-shell-v<n>");
{
  // a changed offline page or SHELL list comes with a new SHELL_CACHE name, so installed apps fetch the new shell. After
  // changing either one: bump SHELL_CACHE in habits/sw.js, then put that version and the hash this prints here
  const PIN = { version: 1, sha256: "23a1c5b8e3c471ad350d64dc686889adaad317aec8c56aec5040168bd929341e" };
  const v = +((sw.match(/var SHELL_CACHE = "bm-habits-shell-v(\d+)";/) || [])[1]);
  const hash = require("crypto").createHash("sha256").update(read("habits/offline.html") + "\n" + SHELL.join("\n")).digest("hex");
  ok(v === PIN.version && hash === PIN.sha256, "SHELL_CACHE v" + v + " matches habits/offline.html and SHELL as pinned (v" + PIN.version + ", sha256 " + hash + ")");
}
const fontUrls = [...read("assets/css/fonts.css").matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((x) => x[1]);
ok(fontUrls.length >= 8 && fontUrls.every((u) => SHELL.includes(u)), "every url() in assets/css/fonts.css is in SHELL (" + [...new Set(fontUrls)].length + " files" + (fontUrls.filter((u) => !SHELL.includes(u)).length ? "; missing " + fontUrls.filter((u) => !SHELL.includes(u)).join(", ") : "") + ")");
const off = read("habits/offline.html");
const sheets = [...off.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((t) => (t[0].match(/href="([^"]+)"/) || [])[1]);
const wantSheets = ["/assets/css/fonts.css", "/assets/css/site.css", "/assets/css/habits.css", "/assets/css/members.css"];
ok(JSON.stringify(sheets) === JSON.stringify(wantSheets) && sheets.every((u) => SHELL.includes(u)), "habits/offline.html links fonts, site, habits and members CSS, all in SHELL: " + sheets.join(", "));
const MON = "/assets/js/monitor.js";
{
  const want = ["/habits/offline.html", MON, ...wantSheets, ...new Set(fontUrls)].sort();
  ok(JSON.stringify(SHELL.slice().sort()) === JSON.stringify(want), "SHELL is exactly the offline page, monitor.js, its four stylesheets and the font files, nothing else (" + SHELL.length + " of " + want.length + ")");
}
{
  // its scripts: monitor.js, first in <head> and from SHELL (tests/monitor-order.test.js checks every page the same way),
  // then the one inline Try again handler; no other script, image or file
  const html = off.replace(/<!--[\s\S]*?-->/g, "");
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((t) => t[0]), srcs = scripts.map((t) => (t.match(/\bsrc="([^"]+)"/) || [])[1]).filter(Boolean);
  ok(JSON.stringify(srcs) === JSON.stringify([MON]) && scripts[0] === '<script src="' + MON + '">' && html.indexOf(scripts[0]) < html.indexOf("</head>") && scripts.length === 2 && SHELL.includes(MON),
    "the offline page's scripts: monitor.js first in <head> (in SHELL), then only the inline Try again handler (" + JSON.stringify(scripts) + ")");
  ok(!/<img\b|url\(|<iframe\b|<link\b(?![^>]*rel="stylesheet")[^>]*\bhref=/.test(html), "the offline page loads no image or other file outside SHELL");
}
ok(off.includes("<h1 class=\"hb-h1\">You&rsquo;re offline.</h1>") && off.includes("Habits needs a connection to load and save. Your check-ins are safe on our servers.") && />Try again<\/button>/.test(off),
  "the offline page's copy: 'You’re offline. Habits needs a connection to load and save. Your check-ins are safe on our servers.' and Try again");
ok(/<meta name="robots" content="noindex, nofollow">/.test(off) && title("habits/offline.html") === "Offline | Bodymath.io", "the offline page is noindex, titled 'Offline | Bodymath.io'");
const swCode = stripComments(sw, "sw.js");
ok(!/pushManager|caches\.match\(e\.request|cache\.put\(req\b/.test(swCode) && (swCode.match(/addEventListener\("fetch"/g) || []).length === 1 &&
  /req\.method !== "GET"\) return/.test(swCode) && /u\.origin !== self\.location\.origin\) return/.test(swCode) && /u\.search \|\| SHELL\.indexOf\(u\.pathname\) < 0\) return/.test(swCode),
  "sw.js: one fetch handler, GET and same-origin only, shell paths without a query only, and no pushManager");

console.log("Test markers render only on the test site");
const idx = read("habits/index.html");
const chips = idx.match(/<span class="hb-test"[^>]*>[^<]*<\/span>/g) || [];
ok(chips.length === 1 && /\sdata-staging-only(\s|>)/.test(chips[0]) && /\shidden(\s|>)/.test(chips[0]), "habits/index.html: the Test chip starts hidden and is marked staging-only: " + chips.join(" "));
const app = read("assets/js/habits/app.js");
ok(/chip\.hidden = !\(window\.BMAuth && window\.BMAuth\.staging\)/.test(app), "app.js shows the Test chip only when BMAuth.staging");
const mem = read("assets/js/members.js");
ok(/<span class="mb-testchip" hidden>Test<\/span>/.test(mem) && /chip\.hidden = !\(A && A\.staging\)/.test(mem), "members.js: the shared header's Test chip starts hidden and shell() shows it only when A.staging");
ok(/<span class="hb-test">Demo<\/span>/.test(read("habits/demo/index.html")), "the demo page keeps its Demo label");

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
