// Launch switches vs vercel.json (C23: the one switch-vs-redirect file). Each launch switch and the redirects that
// hide its pages before launch must agree: switch off -> every address of those pages on the live hosts is
// redirected home; switch on -> none is. Redirect sources are matched the way Vercel matches them: path-to-regexp
// with { strict: true, sensitive: true, delimiter: "/" } (@vercel/routing-utils sourceToRegex). Strict means no
// optional trailing slash, so a rule like "/x/:path*" misses "/x/" and every address ending in "/", and fails here.
//
// Sections, one per area. Each area edits only its own section, so parallel branches merge without conflicts:
//   1. vercel.json shape: the old-address redirect comes first; every has/missing condition names its type
//   2. ACCOUNTS_LIVE (layout.js) vs /profile and /trending-weight-tracker
//   3. PHOTOS_LIVE vs /progress-photos and /body-measurements (F1 fills this in)
//   4. Habits launch (BM_XP_ON) vs /habits and /habits/demo (H7/H4 fill this in)
//   5. Tracker noindex and sitemap vs ACCOUNTS_LIVE (W6 fills this in)
//   6. The public launch (P10, P8): vercel.json parses; the alias 308 (D2-A) is the first rule for every path
// Run: node tests/launch-switch.test.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { pathToRegexp } = require("path-to-regexp");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log("  ok   " + msg); } else { failed++; console.log("  FAIL " + msg); }
}

const vercel = JSON.parse(read("vercel.json"));
const redirects = vercel.redirects || [];
const layout = read("assets/js/layout.js");

// A switch written as `var NAME = true;` or `var NAME = false;` in layout.js (null when it isn't there).
function layoutSwitch(name) {
  const m = layout.match(new RegExp("\\bvar " + name + " = (true|false);"));
  return m ? m[1] === "true" : null;
}

function compile(source) {
  const keys = [];
  return { re: pathToRegexp(source, keys, { strict: true, sensitive: true, delimiter: "/" }), keys };
}
// Host conditions are regexes anchored at both ends, as Vercel applies them. Any other condition, or any "missing",
// counts as "does not apply", so a rule this file can't evaluate never passes as a redirect.
function conditionsHold(rule, host) {
  for (const c of rule.has || []) {
    if (c.type !== "host" || !new RegExp("^" + c.value + "$").test(host)) return false;
  }
  return !(rule.missing && rule.missing.length);
}
// The first redirect Vercel would apply to host + path, with its destination filled in, or null.
function firstRedirect(host, p) {
  for (let i = 0; i < redirects.length; i++) {
    const rule = redirects[i];
    const { re, keys } = compile(rule.source);
    const m = re.exec(p);
    if (!m || !conditionsHold(rule, host)) continue;
    let dest = rule.destination;
    keys.forEach((k, j) => {
      const v = m[j + 1] || "";
      dest = dest.split(":" + k.name + "*").join(v).split(":" + k.name + "+").join(v).split(":" + k.name).join(v);
    });
    return { index: i, dest, status: rule.statusCode || (rule.permanent ? 308 : 307) };
  }
  return null;
}

const ALIAS = "trainbloom-calculators.vercel.app";
const LIVE = ["www.bodymath.io", "bodymath.io"];
const HOSTS = LIVE.concat([ALIAS]);
// Every shape of address a page can be reached by: bare, with the slash, a subpage, a subpage with the slash.
const shapes = (base, sub) => [base, base + "/", base + "/" + sub, base + "/" + sub + "/"];

// Switch off: on www and apex every shape goes home with a temporary redirect; on the old address every shape is
// redirected too (the old-address 308 to www, after which www sends it home). Switch on: none is redirected on
// www and apex, and the old address still sends it to the same path on www.
function checkSwitch(name, on, bases) {
  for (const [base, sub] of bases) {
    for (const p of shapes(base, sub)) {
      for (const host of LIVE) {
        const r = firstRedirect(host, p);
        if (on) ok(r === null, `${name} on: ${host}${p} is served` + (r ? ` (got ${r.status} ${r.dest})` : ""));
        else ok(r !== null && r.dest === "/" && r.status === 307, `${name} off: ${host}${p} -> 307 /` + (r ? (r.dest === "/" && r.status === 307 ? "" : ` (got ${r.status} ${r.dest})`) : " (served)"));
      }
      const a = firstRedirect(ALIAS, p);
      ok(a !== null && a.status === 308 && a.dest === "https://www.bodymath.io" + p, `${ALIAS}${p} -> 308 https://www.bodymath.io${p}` + (a ? "" : " (served)"));
    }
  }
}

console.log("1. vercel.json shape");
{
  const r0 = redirects[0] || {};
  ok((r0.has || []).length === 1 && r0.has[0].type === "host" && r0.has[0].value === ALIAS && r0.source === "/:path(.*)" &&
    r0.destination === "https://www.bodymath.io/:path" && r0.permanent === true,
    "the first redirect sends every path on the old address to the same path on www (308)");
  const conds = [];
  for (const list of [vercel.redirects || [], vercel.rewrites || [], vercel.headers || []]) {
    for (const rule of list) for (const c of (rule.has || []).concat(rule.missing || [])) conds.push(c);
  }
  ok(conds.length > 0 && conds.every((c) => typeof c.type === "string" && c.type.length > 0),
    `every has/missing condition names its type (${conds.length} conditions)`);
  ok(!compile("/x/:path*").re.test("/x/") && compile("/x/:path(.*)").re.test("/x/"),
    "the matcher is strict like Vercel's: \"/x/:path*\" misses \"/x/\", \"/x/:path(.*)\" matches it");
  for (const host of HOSTS.slice(0, 2)) {
    for (const p of ["/", "/protein-calculator-1/", "/fiber-calculator/", "/supplement-research-index/"]) {
      ok(firstRedirect(host, p) === null, `${host}${p} is served (no redirect)`);
    }
  }
}

console.log("2. ACCOUNTS_LIVE vs /profile and /trending-weight-tracker");
{
  const on = layoutSwitch("ACCOUNTS_LIVE");
  ok(on !== null, "layout.js declares ACCOUNTS_LIVE as true or false" + (on === null ? " (not found)" : ` (${on})`));
  if (on !== null) checkSwitch("ACCOUNTS_LIVE", on, [["/profile", "character"], ["/trending-weight-tracker", "x"]]);
}

console.log("3. PHOTOS_LIVE vs /progress-photos and /body-measurements");
{
  // Photos are live only when both switches are on (window.BM_PHOTOS_LIVE = ACCOUNTS_LIVE && PHOTOS_LIVE, C30), and
  // auth.js turns that into the one A.photos value. No URL parameter or stored key can turn them on.
  const auth = read("assets/js/auth.js");
  const ph = layoutSwitch("PHOTOS_LIVE"), acc = layoutSwitch("ACCOUNTS_LIVE");
  ok(ph !== null, "layout.js declares PHOTOS_LIVE as true or false" + (ph === null ? " (not found)" : ` (${ph})`));
  ok(/window\.BM_PHOTOS_LIVE\s*=\s*ACCOUNTS_LIVE\s*&&\s*PHOTOS_LIVE\s*;/.test(layout), "window.BM_PHOTOS_LIVE = ACCOUNTS_LIVE && PHOTOS_LIVE (photos need accounts too)");
  ok(/var PHOTOS = STAGING \|\| \(LIVE_HOST && window\.BM_PHOTOS_LIVE === true\);/.test(auth) && (auth.match(/window\.BM_PHOTOS_LIVE/g) || []).length === 1,
    "auth.js computes one photos value from BM_PHOTOS_LIVE (A.photos)");
  ok(!/\bfeatures\s*:/.test(auth), "BMAuth.features does not exist (C30)");
  ok(!/BM_PHOTOS_LIVE[^\n]*(location\.search|URLSearchParams|localStorage|sessionStorage)/.test(layout + auth) &&
    !/(localStorage|sessionStorage)\.getItem\([^)]*photo/i.test(layout + auth), "no URL parameter or stored key turns photos on");
  const live = ph === true && acc === true;
  if (ph !== null && acc !== null) checkSwitch("PHOTOS_LIVE" + (ph && !acc ? " (without ACCOUNTS_LIVE: off)" : ""), live, [["/progress-photos", "x"], ["/body-measurements", "x"]]);
  for (const host of LIVE) {
    ok(firstRedirect(host, "/progress-photos-old/") === null && firstRedirect(host, "/body-measurementsx") === null, `${host}: no photo rule catches a lookalike path`);
  }
  if (!live) ok(!/progress-photos|body-measurements/.test(read("sitemap.xml")), "photos off: the photo and measurement pages are not in the sitemap");
}

console.log("4. Habits launch (BM_XP_ON) vs /habits and /habits/demo");
{
  // Before the launch deploy every /habits address goes home on the live hosts, after it none does, and /habits/demo
  // and everything under it always goes to /habits/. The state comes from window.BM_XP_ON in layout.js's LAUNCH
  // SWITCH block (a literal, or `NAME || ...` with `var NAME = true|false;`). Until layout.js defines it, the
  // current vercel.json counts as pre-launch, so removing the /habits redirects without the switch fails here.
  const m = layout.match(/window\.BM_XP_ON\s*=\s*([^;]+);/);
  let xp = null;
  if (m) {
    const first = m[1].trim().split(/\s*\|\|\s*/)[0];
    xp = first === "true" ? true : first === "false" ? false : /^[A-Z_][A-Z0-9_]*$/.test(first) ? layoutSwitch(first) : null;
    ok(xp !== null, "window.BM_XP_ON in layout.js reads as a launch switch (" + m[1].trim() + ")");
  }
  const launched = xp === true;
  console.log("  (BM_XP_ON " + (xp === null ? "not defined yet: pre-launch" : xp) + ")");
  checkSwitch("BM_XP_ON", launched, [["/habits", "progress"]]);
  // /habits/demo: on www and apex a temporary redirect to /habits/; on the old address the 308 to www comes first
  for (const p of shapes("/habits/demo", "x")) {
    for (const host of HOSTS) {
      let r = firstRedirect(host, p), via = "";
      if (host === ALIAS && r && r.status === 308 && r.dest === "https://www.bodymath.io" + p) { via = " (via www)"; r = firstRedirect("www.bodymath.io", p); }
      ok(r !== null && r.dest === "/habits/" && r.status === 307, `${host}${p} -> 307 /habits/${via}` + (r ? (r.dest === "/habits/" && r.status === 307 ? "" : ` (got ${r.status} ${r.dest})`) : " (served)"));
    }
  }
}

console.log("5. Tracker noindex and sitemap vs ACCOUNTS_LIVE");
{
  // W6 (Weight) fills this section in: the tracker's noindex and its sitemap entry follow ACCOUNTS_LIVE.
}

console.log("6. The public launch (P10, P8): vercel.json parses; the alias 308 (D2-A) is the first rule for every path");
{
  let parsed = null;
  try { parsed = JSON.parse(read("vercel.json")); } catch (e) { parsed = null; }
  ok(parsed !== null && Array.isArray(parsed.redirects), "vercel.json parses and has a redirects list");
  const r0 = redirects[0] || {};
  ok(Array.isArray(r0.has) && r0.has.length === 1 && r0.has[0].type === "host" && r0.has[0].value === ALIAS && r0.permanent === true,
    "redirects[0] is the alias rule: has [{type:'host', value:'" + ALIAS + "'}], permanent");
  // Vercel matches strictly, so '/:path*' would miss '/' and every address ending in '/'; the rule must catch them all
  for (const p of ["/", "/profile", "/profile/", "/trending-weight-tracker/", "/a/b/", "/privacy/"]) {
    const r = firstRedirect(ALIAS, p);
    ok(r !== null && r.index === 0 && r.status === 308 && r.dest === "https://www.bodymath.io" + p,
      `${ALIAS}${p} -> 308 https://www.bodymath.io${p} by the first rule` + (r ? (r.index === 0 ? "" : ` (rule ${r.index})`) : " (served)"));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
