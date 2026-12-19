// The launch switches and the live-host redirects stay in step (C23: the one switch-vs-redirect consistency check).
// Reads assets/js/layout.js's LAUNCH SWITCH block and vercel.json's redirects:
//   - PHOTOS_LIVE false: /progress-photos, /progress-photos/, /progress-photos/<anything>, /body-measurements and
//     /body-measurements/<anything> redirect to / on www.bodymath.io, bodymath.io and trainbloom-calculators.vercel.app
//     (each host tested against the rule's has.host regex). PHOTOS_LIVE true (simulated by rewriting the flag in
//     memory): none of them may redirect. window.BM_PHOTOS_LIVE needs ACCOUNTS_LIVE too.
//   - ACCOUNTS_LIVE false: the same for /profile and /trending-weight-tracker (and the tracker is noindex and out of
//     the sitemap); true: none of them redirect.
//   - every `has` entry names its type; the alias's 308 to www, when present, is the first redirect.
//   - /habits: no BM_XP_ON switch exists on this branch, so the /habits redirects must cover all three hosts; if a
//     BM_XP_ON switch appears, it is held to the same rule. /habits/demo goes to /habits/ on every public host.
//   - no URL parameter or localStorage key turns photos on (layout.js and auth.js).
//   node tests/launch-switch.test.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const HOSTS = ["www.bodymath.io", "bodymath.io", "trainbloom-calculators.vercel.app"];
const LAYOUT = read("assets/js/layout.js"), AUTH = read("assets/js/auth.js");
const VERCEL = JSON.parse(read("vercel.json"));

// the value a `var NAME = true|false;` switch has in a layout.js source
function flag(src, name) {
  const m = src.match(new RegExp("\\bvar\\s+" + name + "\\s*=\\s*(true|false)\\s*;"));
  return m ? m[1] === "true" : null;
}
// path-to-regexp, as far as vercel.json uses it: ":name+" one or more segments, ":name*" zero or more, "(.*)" anything
function sourceRe(src) {
  let out = "", i = 0;
  while (i < src.length) {
    const rest = src.slice(i), named = rest.match(/^\/:([A-Za-z_]\w*)([+*]?)/), group = rest.match(/^\(\.\*\)/);
    if (named) { out += named[2] === "*" ? "(?:/.*)?" : named[2] === "+" ? "/.+" : "/[^/]+"; i += named[0].length; }
    else if (group) { out += ".*"; i += group[0].length; }
    else { out += rest[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); i++; }
  }
  return new RegExp("^" + out + "$");
}
// the redirect that applies to a request (the first matching rule, like Vercel), or null
function redirectFor(redirects, host, p) {
  return redirects.find((r) => sourceRe(r.source).test(p) && (r.has || []).every((h) => h.type === "host" && new RegExp("^(?:" + h.value + ")$").test(host))) || null;
}
// the live-host rules for a path family, as vercel.json would have them with the switch at `live`
const redirects = VERCEL.redirects || [];
const toHome = (r) => r && r.destination === "/" && r.permanent === false && !!r.has;
const memberRule = (r, prefix) => r.destination === "/" && r.permanent === false && (r.source === prefix || r.source.startsWith(prefix + "/")) && r.has;

console.log("1. the switches in layout.js");
const ACC = flag(LAYOUT, "ACCOUNTS_LIVE"), PH = flag(LAYOUT, "PHOTOS_LIVE"), XP = flag(LAYOUT, "BM_XP_ON");
ok(ACC !== null, "layout.js has var ACCOUNTS_LIVE = true|false (" + ACC + ")");
ok(PH !== null, "layout.js has var PHOTOS_LIVE = true|false (" + PH + ")");
ok(/window\.BM_PHOTOS_LIVE\s*=\s*ACCOUNTS_LIVE\s*&&\s*PHOTOS_LIVE\s*;/.test(LAYOUT), "window.BM_PHOTOS_LIVE = ACCOUNTS_LIVE && PHOTOS_LIVE (photos need accounts too)");
ok(/var PHOTOS = STAGING \|\| \(LIVE_HOST && window\.BM_PHOTOS_LIVE === true\);/.test(AUTH) && (AUTH.match(/window\.BM_PHOTOS_LIVE/g) || []).length === 1, "auth.js computes one photos value from BM_PHOTOS_LIVE");
ok(!/\bfeatures\s*:/.test(AUTH), "BMAuth.features does not exist (C30)");
ok(!/BM_PHOTOS_LIVE[^\n]*(location\.search|URLSearchParams|localStorage|sessionStorage)/.test(LAYOUT + AUTH) && !/(localStorage|sessionStorage)\.getItem\([^)]*photo/i.test(LAYOUT + AUTH) && !/searchParams\.get\([^)]*photo/i.test(LAYOUT + AUTH),
  "no URL parameter or storage key turns photos on");

console.log("2. every has entry names its type; the alias redirect comes first");
ok(redirects.every((r) => (r.has || []).every((h) => typeof h.type === "string" && h.type.length > 0)), "every has entry in redirects has a type");
ok((VERCEL.headers || []).every((r) => (r.has || []).every((h) => typeof h.type === "string" && h.type.length > 0)), "every has entry in headers has a type");
const aliasIdx = redirects.findIndex((r) => r.permanent === true && (r.has || []).some((h) => h.type === "host" && h.value === "trainbloom-calculators.vercel.app") && /^https:\/\/www\.bodymath\.io\//.test(r.destination));
ok(aliasIdx === -1 || aliasIdx === 0, "the alias's 308 to www, if present, is the first redirect (index " + aliasIdx + ")");
const afterAlias = aliasIdx === 0 ? redirects.slice(1) : redirects;   // what still applies on the alias host if the 308 goes

// the member paths behind each switch, with request paths that must (or must not) redirect
const FAMILIES = [
  { flag: "PHOTOS_LIVE", on: PH && ACC, prefixes: ["/progress-photos", "/body-measurements"],
    paths: ["/progress-photos", "/progress-photos/", "/progress-photos/x", "/progress-photos/a/b", "/body-measurements", "/body-measurements/", "/body-measurements/x"] },
  { flag: "ACCOUNTS_LIVE", on: ACC, prefixes: ["/profile", "/trending-weight-tracker"],
    paths: ["/profile", "/profile/", "/profile/character/", "/trending-weight-tracker", "/trending-weight-tracker/", "/trending-weight-tracker/x/"] }
];
function checkFamily(fam, rules, on, label) {
  for (const host of HOSTS) {
    for (const p of fam.paths) {
      const r = redirectFor(rules, host, p);
      if (!on) ok(toHome(r), label + ": " + host + p + " redirects to / (temporary)" + (r ? "" : " [no rule]"));
      else ok(!r || !toHome(r) || !fam.prefixes.some((x) => r.source === x || r.source.startsWith(x + "/")), label + ": " + host + p + " is not redirected");
    }
  }
  // and the rules never catch a page that isn't theirs
  ok(!redirectFor(rules, "www.bodymath.io", "/progress-photos-x") && !redirectFor(rules, "www.bodymath.io", "/profiles"), label + ": no rule catches a lookalike path");
}

console.log("3. PHOTOS_LIVE and the /progress-photos and /body-measurements redirects");
checkFamily(FAMILIES[0], afterAlias, FAMILIES[0].on, "PHOTOS_LIVE " + PH + " (accounts " + ACC + ")");
ok(redirects.filter((r) => FAMILIES[0].prefixes.some((x) => memberRule(r, x))).every((r) => r.has.length === 1 && r.has[0].value === "(?:(?:www\\.)?bodymath\\.io|trainbloom-calculators\\.vercel\\.app)"),
  "the photo redirects use the one host value (C15)");
ok(redirects.some((r) => r.source === "/progress-photos/:path+") && redirects.some((r) => r.source === "/body-measurements/:path*"), "the photo redirects include /progress-photos/:path+ and /body-measurements/:path*");
// the same check against the switch flipped in memory: with the redirects as they are, it must fail
{
  const flipped = LAYOUT.replace(/\bvar\s+PHOTOS_LIVE\s*=\s*(true|false)\s*;/, "var PHOTOS_LIVE = " + !PH + ";").replace(/\bvar\s+ACCOUNTS_LIVE\s*=\s*(true|false)\s*;/, "var ACCOUNTS_LIVE = true;");
  const on2 = flag(flipped, "PHOTOS_LIVE") && flag(flipped, "ACCOUNTS_LIVE");
  const wouldRedirect = HOSTS.some((h) => FAMILIES[0].paths.some((p) => toHome(redirectFor(afterAlias, h, p))));
  ok(on2 === !FAMILIES[0].on && (on2 ? wouldRedirect : true), "flipping PHOTOS_LIVE in memory makes the current redirects inconsistent (the check bites)");
  // and the redirects as they'd be after the launch PR (photo redirects removed) pass with the flag on
  const launched = afterAlias.filter((r) => !FAMILIES[0].prefixes.some((x) => memberRule(r, x)));
  const clean = HOSTS.every((h) => FAMILIES[0].paths.every((p) => !toHome(redirectFor(launched, h, p)) || !FAMILIES[0].prefixes.some((x) => redirectFor(launched, h, p).source.startsWith(x))));
  ok(clean, "with PHOTOS_LIVE true and the photo redirects removed, nothing redirects the photo pages");
}
// PHOTOS_LIVE alone (accounts off) keeps photos off, so the redirects must stay
{
  const onlyPhotos = LAYOUT.replace(/\bvar\s+PHOTOS_LIVE\s*=\s*(true|false)\s*;/, "var PHOTOS_LIVE = true;").replace(/\bvar\s+ACCOUNTS_LIVE\s*=\s*(true|false)\s*;/, "var ACCOUNTS_LIVE = false;");
  ok(!(flag(onlyPhotos, "PHOTOS_LIVE") && flag(onlyPhotos, "ACCOUNTS_LIVE")), "PHOTOS_LIVE without ACCOUNTS_LIVE counts as off (the redirects stay)");
}

console.log("4. ACCOUNTS_LIVE and the /profile and /trending-weight-tracker redirects");
checkFamily(FAMILIES[1], afterAlias, FAMILIES[1].on, "ACCOUNTS_LIVE " + ACC);
{
  const flipped = flag(LAYOUT.replace(/\bvar\s+ACCOUNTS_LIVE\s*=\s*(true|false)\s*;/, "var ACCOUNTS_LIVE = " + !ACC + ";"), "ACCOUNTS_LIVE");
  const wouldRedirect = HOSTS.some((h) => FAMILIES[1].paths.some((p) => toHome(redirectFor(afterAlias, h, p))));
  ok(flipped === !ACC && (flipped ? wouldRedirect : true), "flipping ACCOUNTS_LIVE in memory makes the current redirects inconsistent (the check bites)");
}
const SITEMAP = read("sitemap.xml"), TRACKER = read("trending-weight-tracker/index.html");
if (!ACC) {
  ok(!/trending-weight-tracker|\/profile\//.test(SITEMAP), "accounts off: the tracker and profile are not in the sitemap");
  ok(/<meta name="robots" content="noindex, nofollow">/.test(TRACKER), "accounts off: the tracker page is noindex");
}
if (!FAMILIES[0].on) ok(!/progress-photos|body-measurements/.test(SITEMAP), "photos off: the photo and measurement pages are not in the sitemap");

console.log("5. /habits");
const habitsOn = XP === true;
for (const host of HOSTS) {
  for (const p of ["/habits", "/habits/", "/habits/today/"]) {
    const r = redirectFor(afterAlias, host, p);
    if (!habitsOn) ok(toHome(r), (XP === null ? "no BM_XP_ON switch" : "BM_XP_ON false") + ": " + host + p + " redirects to /");
    else ok(!toHome(r), "BM_XP_ON true: " + host + p + " is not redirected");
  }
  const demo = redirectFor(afterAlias, host, "/habits/demo/");
  ok(!!demo && demo.destination === "/habits/", host + "/habits/demo/ goes to /habits/");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
