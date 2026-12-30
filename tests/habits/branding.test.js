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
ok(/var chip = window\.BMAuth && window\.BMAuth\.staging \? '<span class="hb-test hb-titlechip">Test<\/span>' : "";/.test(app), "app.js: the Test marker after the Habits title (H9) is drawn only when BMAuth.staging");
const mem = read("assets/js/members.js");
ok(/<span class="mb-testchip" hidden>Test<\/span>/.test(mem) && /chip\.hidden = !\(A && A\.staging\)/.test(mem), "members.js: the shared header's Test chip starts hidden and shell() shows it only when A.staging");
ok(/<span class="hb-test">Demo<\/span>/.test(read("habits/demo/index.html")), "the demo page keeps its Demo label");

// H4.4: Habits copy never says "streak" (XP, levels and badges are the rewards; no copy suggests a run to keep alive).
// What a visitor can read: every string literal in assets/js/habits/*.js and habits/sw.js (COPY_ constants and the
// HTML templates included, comments left out), the text and the read-aloud or shown attributes of the habits/ pages,
// and the Habits sections of README.md and PRODUCT.md. Tags, class names and other markup inside them are not read.
console.log("no Habits copy says 'streak'");
const STREAK = /streak/i;
// The string literals of a script (quotes and template text; ${...} parts are code), comments and regex literals skipped.
function jsStrings(src) {
  const out = [];
  let i = 0, prev = "";
  const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]|^$|\b(return|typeof|case|in|of|void|delete|new)$/;
  function code(stopAtBrace) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i], d = src[i + 1];
      if (c === "/" && d === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (c === '"' || c === "'") { let j = i + 1, t = ""; while (j < src.length && src[j] !== c) { if (src[j] === "\\") { t += src[j] + src[j + 1]; j += 2; } else t += src[j++]; } out.push(t); i = j + 1; prev = "x"; continue; }
      if (c === "`") { i++; template(); prev = "x"; continue; }
      if (c === "/" && REGEX_AFTER.test(prev)) {
        let j = i + 1, cls = false;
        while (j < src.length && (cls || src[j] !== "/")) { if (src[j] === "\\") j++; else if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; j++; }
        i = j + 1; while (/[a-z]/.test(src[i] || "")) i++; prev = "x"; continue;
      }
      if (stopAtBrace) { if (c === "{") depth++; else if (c === "}") { if (depth === 0) { i++; return; } depth--; } }
      if (/\s/.test(c)) { i++; continue; }
      if (/[\w$]/.test(c)) { let j = i; while (/[\w$]/.test(src[j] || "")) j++; prev = src.slice(i, j); i = j; continue; }
      prev = c; i++;
    }
  }
  function template() {
    let t = "";
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") { t += src[i] + src[i + 1]; i += 2; }
      else if (src[i] === "$" && src[i + 1] === "{") { out.push(t); t = ""; i += 2; code(true); }
      else t += src[i++];
    }
    out.push(t); i++;
  }
  code(false);
  return out.map((t) => t.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16))));
}
// What a reader sees of a piece of HTML: its text plus the attributes that are shown or read aloud; tags otherwise dropped.
const SHOWN_ATTR = /\s(?:aria-label|aria-description|title|alt|placeholder|value|content|data-label)\s*=\s*("[^"]*"|'[^']*')/gi;
function shownText(html) {
  return html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, (tag) => " " + Array.from(tag.matchAll(SHOWN_ATTR), (m) => m[1].slice(1, -1)).join(" ") + " ");
}
// A Markdown section: from its heading line to the next heading of the same or a higher level.
function mdSection(src, heading) {
  const lines = src.split("\n"), at = lines.findIndex((l) => l.trim() === heading);
  if (at < 0) return "";
  const level = heading.match(/^#+/)[0].length;
  const end = lines.findIndex((l, k) => k > at && /^#+\s/.test(l) && l.match(/^#+/)[0].length <= level);
  return lines.slice(at, end < 0 ? lines.length : end).join("\n");
}
// A Markdown paragraph or list: from the line that starts with `start` to the next blank line.
function mdBlock(src, start) {
  const lines = src.split("\n"), at = lines.findIndex((l) => l.startsWith(start));
  if (at < 0) return "";
  const end = lines.findIndex((l, k) => k > at && l.trim() === "");
  return lines.slice(at, end < 0 ? lines.length : end).join("\n");
}
const habitsJs = fs.readdirSync(path.join(ROOT, "assets/js/habits")).filter((f) => /\.js$/.test(f)).map((f) => "assets/js/habits/" + f).concat(["habits/sw.js"]);
const habitsHtml = walk("habits", []).filter((f) => /\.html$/.test(f));
const streakHits = [];
const literals = {};
for (const f of habitsJs) {
  literals[f] = jsStrings(read(f));
  for (const t of literals[f]) if (STREAK.test(shownText(t))) streakHits.push(f + ": " + JSON.stringify(t.slice(0, 120)));
}
for (const f of habitsHtml) if (STREAK.test(shownText(read(f)))) streakHits.push(f + ": " + (shownText(read(f)).match(/[^\n]*streak[^\n]*/i) || [""])[0].trim().slice(0, 120));
const readmeHabits = mdSection(read("README.md"), "## Habits");
const productHabits = [mdBlock(read("PRODUCT.md"), "**Built, rolled out by its mode: Habits**"), mdBlock(read("PRODUCT.md"), "- Habits:")].join("\n");
if (STREAK.test(readmeHabits)) streakHits.push("README.md ## Habits: " + readmeHabits.match(/[^\n]*streak[^\n]*/i)[0].trim().slice(0, 120));
if (STREAK.test(productHabits)) streakHits.push("PRODUCT.md Habits: " + productHabits.match(/[^\n]*streak[^\n]*/i)[0].trim().slice(0, 120));
// the scan reaches what it claims to: every COPY_ constant, the rendered templates, both pages and both docs' sections
const appJs = read("assets/js/habits/app.js");
const copyConsts = Array.from(appJs.matchAll(/\bCOPY_\w+\s*=\s*"((?:[^"\\]|\\.)*)"/g), (m) => m[1].replace(/\\u([0-9a-fA-F]{4})/g, (x, h) => String.fromCharCode(parseInt(h, 16))));
ok(copyConsts.length >= 10 && copyConsts.every((c) => literals["assets/js/habits/app.js"].includes(c)),
  "every COPY_ constant in app.js is among the scanned strings (" + copyConsts.length + " constants, " + Object.values(literals).reduce((n, a) => n + a.length, 0) + " literals in " + habitsJs.length + " files)");
ok(literals["assets/js/habits/app.js"].some((t) => t.includes('<p class="hb-sub">')) && shownText('<p class="hb-sub">Keep it up</p>').trim() === "Keep it up" &&
  literals["assets/js/habits/logic.js"].length > 0, "the rendered HTML templates in app.js are scanned for their text, and logic.js is scanned");
ok(habitsHtml.includes("habits/index.html") && habitsHtml.includes("habits/demo/index.html") && /Bodymath Habits/.test(shownText(read("habits/index.html"))),
  "the scan covers the text of " + habitsHtml.join(" and "));
ok(/Bodymath Habits/.test(readmeHabits) && /Push reminders/.test(readmeHabits) && /XP and levels/.test(productHabits) && /check-in/.test(productHabits),
  "the scan covers README.md's Habits section and PRODUCT.md's Habits capability and vocabulary lines");
// the scanner itself: strings and template text are seen, comments, regex literals, ${} code and markup are not
const probe = jsStrings('var a = "Day streak"; // streak\n/* streak */ var r = /streak/i; var t = `x ${streak} Keep your streak`; var c = \'<b class="streak-x">ok</b>\';');
ok(probe.some((t) => t === "Day streak") && probe.some((t) => / Keep your streak$/.test(t)) && !probe.some((t) => /^\s*streak\s*$/.test(t)) &&
  !STREAK.test(shownText(probe[probe.length - 1])) && STREAK.test(shownText('<button aria-label="Streak">x</button>')),
  "the scanner keeps strings, template text and shown attributes, and drops comments, regex literals, ${} code and class names");
ok(streakHits.length === 0, "no Habits copy contains 'streak'" + (streakHits.length ? "\n        " + streakHits.join("\n        ") : ""));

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
  // the consumer health data page says the same, in both places reminders come up: why the data is used, and who sees it
  const chd = read("consumer-health-data/index.html").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&rsquo;/g, "\u2019").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  const once = (chd.match(/once reminders are switched on/g) || []).length;
  ok(pushShips || (once >= 2 && [
    "habits back to you, and, once reminders are switched on, send them.",
    "push services , only once reminders are switched on, deliver them."
  ].every((t) => chd.includes(t))), "consumer health data page says 'once reminders are switched on' for the use of the data and for the push services (" + once + " times)");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
