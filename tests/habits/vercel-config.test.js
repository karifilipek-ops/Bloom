// Habits in vercel.json (H7): /habits/demo/ is never served on a production host, /habits/ stays uncached and
// noindex, and the /habits redirects match the launch state below. Resolves redirects the way Vercel does (first
// match wins, `has` host values are full-match patterns), following each chain to where the visitor ends up.
//   node tests/habits/vercel-config.test.js
// LAUNCHED is the one-line flip for the launch deploy: false = before launch (/habits and /habits/* on the
// production hosts redirect to the home page); true = after (those six redirects are removed from vercel.json, and
// /habits/ is served). Either way /habits/demo and /habits/demo/* redirect to /habits/ on every production host.
"use strict";
const LAUNCHED = false;

const fs = require("fs"), path = require("path");
const { pathToRegexp } = require("path-to-regexp");
const ROOT = path.join(__dirname, "..", "..");
const v = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const PROD = ["bodymath.io", "www.bodymath.io", "trainbloom-calculators.vercel.app"];
const OTHER = ["localhost", "trainbloom-calculators-git-x-bloom-f5b2.vercel.app", "habits-staging.example.test"];
const HOST_RULE = "(?:(?:www\\.)?bodymath\\.io|trainbloom-calculators\\.vercel\\.app)";   // C15, as vercel.json spells it

// Vercel compiles redirect sources the strict way (as tests/redirects.test.js does): "/x/:path*" does not match "/x/"
// or any path ending in "/", so the catch-all rules have to be spelled "/x/:path(.*)".
function compile(source) {
  const keys = [];
  const re = pathToRegexp(source, keys, { strict: true, sensitive: true, delimiter: "/" });
  return { re, keys };
}
const hostMatches = (value, host) => new RegExp("^(?:" + value + ")$").test(host);
function firstRedirect(host, p) {
  for (const r of v.redirects || []) {
    const hostHas = (r.has || []).filter((h) => h.type === "host");
    if ((r.has || []).some((h) => h.type !== "host")) continue;           // header/query/cookie rules: not used here
    if (!hostHas.every((h) => hostMatches(h.value, host))) continue;
    const { re, keys } = compile(r.source);
    const m = re.exec(p);
    if (!m) continue;
    let dest = r.destination;
    keys.forEach((k, i) => { dest = dest.replace(new RegExp(":" + k.name + "\\*?"), m[i + 1] == null ? "" : m[i + 1]); });
    return { rule: r, dest };
  }
  return null;
}
// every hop until nothing redirects: [{host, path}, ...]
function chain(host, p) {
  const hops = [{ host, path: p }];
  for (let i = 0; i < 6; i++) {
    const r = firstRedirect(host, p);
    if (!r) break;
    const u = new URL(r.dest, "https://" + host);
    host = u.host; p = u.pathname;
    hops.push({ host, path: p });
  }
  return hops;
}
const where = (hops) => hops.map((h) => h.host + h.path).join(" -> ");
const isDemo = (p) => /^\/habits\/demo(\/|$)/.test(p);

console.log("/habits/demo/ is never served on a production host");
const demoRules = (v.redirects || []).filter((r) => /^\/habits\/demo/.test(r.source));
ok(demoRules.length === 2 && demoRules.map((r) => r.source).sort().join() === "/habits/demo,/habits/demo/:path(.*)", "two demo redirects: /habits/demo and /habits/demo/:path(.*)");
ok(demoRules.every((r) => r.destination === "/habits/" && r.permanent === false && r.has && r.has.length === 1 && r.has[0].type === "host" && r.has[0].value === HOST_RULE),
  "each goes to /habits/ (not permanent) on the C15 host rule");
for (const host of PROD) {
  for (const p of ["/habits/demo", "/habits/demo/", "/habits/demo/index.html", "/habits/demo/x/", "/habits/demo/x/y"]) {
    const hops = chain(host, p), last = hops[hops.length - 1];
    ok(!isDemo(last.path) && hops.slice(1).some((h) => h.path === "/habits/" && h.host.endsWith("bodymath.io")) && hops.length > 1,
      host + p + " ends off the demo, through /habits/: " + where(hops));
  }
}
for (const host of OTHER) {
  ok(chain(host, "/habits/demo/").length === 1, host + "/habits/demo/ is served (previews and local copies keep the demo)");
}

console.log("/habits/ on the production hosts: " + (LAUNCHED ? "launched (served)" : "before launch (redirected home)"));
for (const host of PROD) {
  for (const p of ["/habits", "/habits/", "/habits/progress/", "/habits/sw.js", "/habits/manifest.webmanifest"]) {
    const hops = chain(host, p), last = hops[hops.length - 1];
    if (LAUNCHED) ok(/^\/habits(\/|$)/.test(last.path) && !isDemo(last.path) && hops.every((h) => !(h.path === "/" && hops.length > 1)), host + p + " is served: " + where(hops));
    else ok(last.path === "/" && last.host.endsWith("bodymath.io"), host + p + " goes to the home page: " + where(hops));
  }
}
const habitsRules = (v.redirects || []).filter((r) => /^\/habits(\/|$)/.test(r.source) && !/^\/habits\/demo/.test(r.source));
ok(LAUNCHED ? habitsRules.length === 0 : habitsRules.length === 6, (LAUNCHED ? "no" : "exactly six") + " /habits redirects besides the demo ones (found " + habitsRules.length + ")");
for (const host of OTHER) ok(chain(host, "/habits/").length === 1, host + "/habits/ is served");

console.log("/habits/ is never cached publicly and never indexed");
for (const src of ["/habits", "/habits/(.*)"]) {
  const h = (v.headers || []).find((x) => x.source === src && !x.has);
  const val = (k) => h && (h.headers.find((x) => x.key.toLowerCase() === k.toLowerCase()) || {}).value;
  ok(!!h && /no-store/.test(val("Cache-Control") || "") && /noindex/.test(val("X-Robots-Tag") || ""), src + ": Cache-Control no-store and X-Robots-Tag noindex");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
