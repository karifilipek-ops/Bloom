// vercel.json redirects, matched the way Vercel matches them.
// Vercel compiles every redirect source with path-to-regexp using { strict: true, sensitive: true, delimiter: "/" }
// (@vercel/routing-utils, sourceToRegex). Strict means no optional trailing slash: "/:path*" matches neither "/"
// nor any path that ends in "/", and every page on this site is a folder whose address ends in "/".
const fs = require("fs");
const path = require("path");
const { pathToRegexp } = require("path-to-regexp");

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log("  ok   " + msg); } else { failed++; console.log("  FAIL " + msg); }
}

const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
const redirects = vercel.redirects || [];

function compile(source) {
  const keys = [];
  const re = pathToRegexp(source, keys, { strict: true, sensitive: true, delimiter: "/" });
  return { re, keys };
}

// Every condition used in this file is a host condition; anything else counts as "does not apply".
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
const PREVIEW = "trainbloom-calculators-git-some-branch-bloom-f5b2.vercel.app";

console.log("1. The matcher behaves like Vercel's (strict)");
ok(!compile("/:path*").re.test("/") && !compile("/:path*").re.test("/fiber-calculator/"),
  "\"/:path*\" matches neither \"/\" nor a path ending in \"/\" (why the old-address rule can't use it)");
ok(!compile("/profile/:path+").re.test("/profile/") && compile("/profile/").re.test("/profile/"),
  "\"/profile/:path+\" does not match \"/profile/\"; \"/profile/\" does");

console.log("2. The old address sends every path to the same path on www (D2-A)");
ok(redirects.length > 0 && (redirects[0].has || []).some((c) => c.type === "host" && c.value === ALIAS) && redirects[0].permanent === true,
  "the first redirect is the old address's permanent one");
const aliasPaths = ["/", "/protein-calculator-1/", "/protein-calculator-1", "/fiber-calculator/", "/supplement-research-index/",
  "/profile/", "/profile", "/profile/character/", "/trending-weight-tracker/", "/post/some-old-post", "/a/b/c/"];
for (const p of aliasPaths) {
  const r = firstRedirect(ALIAS, p);
  ok(r && r.index === 0 && r.status === 308 && r.dest === "https://www.bodymath.io" + p,
    `${ALIAS}${p} -> 308 https://www.bodymath.io${p}` + (r ? "" : " (not redirected)") + (r && r.dest !== "https://www.bodymath.io" + p ? ` (got ${r.status} ${r.dest})` : ""));
}

// Which way it should be follows the one accounts switch (layout.js ACCOUNTS_LIVE), so a half-done flip fails either way.
const ON = /var ACCOUNTS_LIVE\s*=\s*true;/.test(fs.readFileSync(path.join(__dirname, "../assets/js/layout.js"), "utf8"));
console.log("3. The live site keeps its pages, and " + (ON ? "serves the member pages (accounts are on)" : "sends member pages home while accounts are off"));
for (const host of LIVE) {
  for (const p of ["/", "/protein-calculator-1/", "/fiber-calculator/", "/supplement-research-index/"]) {
    ok(firstRedirect(host, p) === null, `${host}${p} is served (no redirect)`);
  }
  for (const p of ["/profile", "/profile/", "/profile/character", "/profile/character/",
    "/trending-weight-tracker", "/trending-weight-tracker/", "/trending-weight-tracker/x/"]) {
    const r = firstRedirect(host, p);
    if (ON) { ok(r === null, `${host}${p} is served (no redirect)`); continue; }
    ok(r && r.status === 307 && r.dest === "/", `${host}${p} -> 307 /` + (r ? (r.dest === "/" ? "" : ` (got ${r.status} ${r.dest})`) : " (not redirected)"));
  }
}

console.log("4. A preview link is left alone");
for (const p of ["/", "/profile/", "/trending-weight-tracker/", "/protein-calculator-1/"]) {
  ok(firstRedirect(PREVIEW, p) === null, `preview ${p} is served (no redirect)`);
}

console.log("5. The retired Creatine calculator sends its visitors home, on every host (archive/creatine-calculator/)");
for (const host of LIVE.concat([PREVIEW])) {
  for (const p of ["/creatine-calculator", "/creatine-calculator/", "/creatine-calculator/index.html", "/creatine-calculator/x/"]) {
    const r = firstRedirect(host, p);
    ok(r && r.status === 307 && r.dest === "/", `${host}${p} -> 307 /` + (r ? (r.dest === "/" ? "" : ` (got ${r.status} ${r.dest})`) : " (not redirected)"));
  }
}
const viaAlias = firstRedirect(ALIAS, "/creatine-calculator/");
ok(viaAlias && viaAlias.dest === "https://www.bodymath.io/creatine-calculator/" && firstRedirect("www.bodymath.io", "/creatine-calculator/").dest === "/",
  "the old address's link goes to www first, then home");
ok(firstRedirect("www.bodymath.io", "/creatine-calculator-2/") === null, "a look-alike path is not caught");

console.log("6. The Strength Standards calculator joined the 1-Rep Max page, for good (archive/strength-standards-calculator/)");
for (const host of LIVE.concat([PREVIEW])) {
  for (const p of ["/strength-standards-calculator", "/strength-standards-calculator/", "/strength-standards-calculator/index.html", "/strength-standards-calculator/x/"]) {
    const r = firstRedirect(host, p);
    ok(r && r.status === 308 && r.dest === "/1-rep-max-calculator/", `${host}${p} -> 308 /1-rep-max-calculator/`);
  }
  ok(firstRedirect(host, "/1-rep-max-calculator/") === null, `${host}/1-rep-max-calculator/ is served (no loop)`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
