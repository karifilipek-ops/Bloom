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
//   7. ACCOUNTS_LIVE vs the published privacy page: switched on, privacy/index.html must be the signed-off policy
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
  // The tracker's Coming soon page: once the tool is live, an old link to it opens the tool instead.
  for (const host of LIVE) for (const p of ["/coming-soon/trending-weight-tracker", "/coming-soon/trending-weight-tracker/"]) {
    const r = firstRedirect(host, p);
    ok(on ? r !== null && r.dest === "/trending-weight-tracker/" && r.status === 307 : r === null, `${host}${p} ${on ? "-> 307 the live tracker" : "is served while the tracker is off"}`);
  }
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
  // W6 (Weight): the tracker's noindex and its sitemap entry follow ACCOUNTS_LIVE, and so do its four redirects
  // (section 2 matches them the way Vercel does). Launch day, only with Tony's go: remove the 4 redirects, the noindex
  // line, add the sitemap entry and flip ACCOUNTS_LIVE in one change. The checker is a pure function over the files;
  // the in-memory copies below show it catches a half-flipped launch.
  const TRACKER_URL = "https://www.bodymath.io/trending-weight-tracker/";
  const TRACKER_SOURCES = ["/trending-weight-tracker", "/trending-weight-tracker/", "/trending-weight-tracker/:path+", "/trending-weight-tracker/:path+/"];

  // files: { layout, vercel (parsed JSON), html, sitemap } → a list of problems (empty: consistent)
  function checkTracker(files) {
    const out = [];
    const m = /\bvar\s+ACCOUNTS_LIVE\s*=\s*(true|false)\s*;/.exec(files.layout);
    if (!m) return ["layout.js: no 'var ACCOUNTS_LIVE = true|false;'"];
    const live = m[1] === "true";
    const redirects = (files.vercel.redirects || []).filter((r) => r.source === "/trending-weight-tracker" || String(r.source).startsWith("/trending-weight-tracker/"));
    const noindex = /<meta\s+name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(files.html);
    const inSitemap = files.sitemap.includes("<loc>" + TRACKER_URL + "</loc>");
    if (live) {
      if (redirects.length) out.push("ACCOUNTS_LIVE is true but vercel.json still redirects " + redirects.map((r) => r.source).join(", "));
      if (noindex) out.push("ACCOUNTS_LIVE is true but trending-weight-tracker/index.html is still noindex");
      if (!inSitemap) out.push("ACCOUNTS_LIVE is true but sitemap.xml does not list " + TRACKER_URL);
    } else {
      const have = redirects.map((r) => r.source);
      TRACKER_SOURCES.forEach((s) => { if (!have.includes(s)) out.push("ACCOUNTS_LIVE is false but the redirect for " + s + " is missing"); });
      redirects.forEach((r) => (r.has || []).forEach((h) => { if (!h || !h.type) out.push("the redirect for " + r.source + " has a 'has' entry without a type"); }));
      if (!noindex) out.push("ACCOUNTS_LIVE is false but trending-weight-tracker/index.html has no noindex meta");
      if (inSitemap) out.push("ACCOUNTS_LIVE is false but sitemap.xml lists " + TRACKER_URL);
    }
    return out;
  }

  {
    const real = { layout: read("assets/js/layout.js"), vercel: JSON.parse(read("vercel.json")), html: read("trending-weight-tracker/index.html"), sitemap: read("sitemap.xml") };
    const now = checkTracker(real);
    ok(now.length === 0, "the repo as it is: consistent" + (now.length ? " (" + now.join("; ") + ")" : ""));
    const live = /\bvar\s+ACCOUNTS_LIVE\s*=\s*true\b/.test(real.layout);
    console.log("        (ACCOUNTS_LIVE is " + live + ")");

    // in-memory copies: the switch flipped alone, and a launch half done the other way round
    const flip = (src, to) => src.replace(/(\bvar\s+ACCOUNTS_LIVE\s*=\s*)(true|false)/, "$1" + to);
    const noRedirects = (v) => Object.assign({}, v, { redirects: v.redirects.filter((r) => !(r.source === "/trending-weight-tracker" || String(r.source).startsWith("/trending-weight-tracker/"))) });
    const dropNoindex = (h) => h.replace(/<meta\s+name=["']robots["'][^>]*>/i, "");
    const addSitemap = (s) => s.replace("</urlset>", "  <url><loc>" + TRACKER_URL + "</loc></url>\n</urlset>");
    const offBase = { layout: flip(real.layout, "false"), vercel: JSON.parse(read("vercel.json")), html: real.html, sitemap: real.sitemap };
    if (!live) {
      const half = checkTracker(Object.assign({}, real, { layout: flip(real.layout, "true") }));
      ok(half.length === 3, "ACCOUNTS_LIVE flipped to true with the redirects, noindex and sitemap untouched: caught (" + half.length + " problems)");
      const oneGone = Object.assign({}, real, { vercel: Object.assign({}, real.vercel, { redirects: real.vercel.redirects.filter((r) => r.source !== "/trending-weight-tracker/:path+") }) });
      const r1 = checkTracker(oneGone);
      ok(r1.length === 1 && /:path\+ is missing/.test(r1[0]), "ACCOUNTS_LIVE false with one redirect removed: caught (" + r1.join("; ") + ")");
      const untyped = JSON.parse(read("vercel.json")); untyped.redirects.find((r) => r.source === "/trending-weight-tracker").has[0] = { value: "bodymath.io" };
      ok(checkTracker(Object.assign({}, real, { vercel: untyped })).some((p) => /without a type/.test(p)), "ACCOUNTS_LIVE false with a 'has' entry that has no type: caught");
      ok(checkTracker(Object.assign({}, real, { html: dropNoindex(real.html) })).length === 1, "ACCOUNTS_LIVE false without the noindex meta: caught");
      ok(checkTracker(Object.assign({}, real, { sitemap: addSitemap(real.sitemap) })).length === 1, "ACCOUNTS_LIVE false with the tracker in the sitemap: caught");
      const launched = { layout: flip(real.layout, "true"), vercel: noRedirects(real.vercel), html: dropNoindex(real.html), sitemap: addSitemap(real.sitemap) };
      ok(checkTracker(launched).length === 0, "a full launch (all four edits together) passes");
      ok(checkTracker(Object.assign({}, launched, { vercel: real.vercel })).length === 1, "a launch that keeps the redirects: caught");
    } else {
      const half = checkTracker(Object.assign({}, real, { layout: flip(real.layout, "false") }));
      ok(half.length >= 3, "ACCOUNTS_LIVE flipped back to false alone: caught (" + half.length + " problems)");
      ok(checkTracker(offBase).length > 0, "ACCOUNTS_LIVE false on the launched files: caught");
    }
    ok(checkTracker({ layout: "var X = 1;", vercel: { redirects: [] }, html: "", sitemap: "" }).length === 1, "no ACCOUNTS_LIVE line at all: caught");
  }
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

console.log("7. ACCOUNTS_LIVE vs the published privacy page (X4, X6; runbook Phase 0 step 6 and Phase 7 step 1)");
{
  // The launch PR flips ACCOUNTS_LIVE in layout.js; that same PR must publish the signed-off privacy page, which
  // describes the error reports monitor.js sends (data-inv="error-reports") and progress photos (id="photos").
  // ACCOUNTS_LIVE=true in the environment turns the check on with the switch still off (it can never turn it off).
  const inRepo = layoutSwitch("ACCOUNTS_LIVE") === true, forced = process.env.ACCOUNTS_LIVE === "true";
  if (!inRepo && !forced) {
    ok(true, "ACCOUNTS_LIVE is off in layout.js: privacy/index.html may still be the early page");
  } else {
    const why = inRepo ? "ACCOUNTS_LIVE = true in layout.js" : "ACCOUNTS_LIVE=true in the environment";
    let priv = "";
    try { priv = read("privacy/index.html"); } catch (e) { priv = ""; }
    ok(/\bdata-inv="error-reports"/.test(priv) && /short technical report/.test(priv),
      why + ": privacy/index.html has the error-reports paragraph (data-inv=\"error-reports\", 'short technical report')");
    ok(/\bid="photos"/.test(priv), why + ": privacy/index.html has the Progress photos section (id=\"photos\")");
    ok(priv !== "" && !/TONY:/.test(priv), why + ": privacy/index.html has no TONY: placeholder left");
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
