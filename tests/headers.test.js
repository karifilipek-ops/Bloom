// Security headers: resolves vercel.json `headers` the way Vercel does and checks the RESOLVED values per path.
//   node tests/headers.test.js
// Vercel walks the headers array in order; every rule whose source matches the path (path-to-regexp 6, strict,
// case-sensitive) and whose `has` conditions all hold adds its headers, and a later rule replaces an earlier value for
// the same key (keys compare case-insensitively). Host conditions are full-match regexes; the site is checked as
// www.bodymath.io, and the alias rule as trainbloom-calculators.vercel.app.
// Layout this test holds in place: ONE global block (source "/(.*)", no `has`) FIRST, so every later rule (the alias
// X-Robots-Tag rule, /habits, /body-measurements, member paths, /progress-photos) can tighten it. The HSTS value lives
// only in that block, so changing it is a one-line edit.
const fs = require("fs");
const path = require("path");
const { pathToRegexp } = require("path-to-regexp");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const SITE = "www.bodymath.io", ALIAS = "trainbloom-calculators.vercel.app";
const SUPABASE = ["ibuoklisbfeomrtjedui.supabase.co", "ybhxqpeylfomfprdbkud.supabase.co"]; // production, staging
const REPORT_PATH = "/api/monitor/csp";
const HSTS_ALLOWED = ["max-age=63072000", "max-age=63072000; includeSubDomains; preload"]; // second only with Tony's D14 yes
const GLOBAL = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=()",
  "x-frame-options": "DENY",
  "reporting-endpoints": `csp="${REPORT_PATH}"`,
};
const PUBLIC_PATHS = ["/", "/protein-calculator-1/", "/calorie-calculator-tdee/", "/privacy/", "/learn/"];
const MEMBER_PATHS = ["/habits", "/habits/", "/habits/today/", "/body-measurements", "/body-measurements/", "/profile/", "/trending-weight-tracker/"];

// https:// hosts referenced in assets/js and api that the browser never loads from, so the CSP does not list them.
// Anything not here and not in the CSP fails the coverage check: a new third party cannot be added silently.
const NOT_LOADED = {
  "schema.org": "JSON-LD @context value",
  "www.w3.org": "XML/SVG namespace",
  "www.instagram.com": "profile link",
  "openstax.org": "source links in the muscle map",
  "dsld.od.nih.gov": "label links in Supplement Check",
  "github.com": "documentation links in vendored error text",
  "developer.mozilla.org": "documentation link in vendored error text",
  "us.posthog.com": "PostHog ui_host (links to the PostHog app; data goes through the same-origin /ingest proxy)",
  "api.github.com": "server-side fetch in api/ (CSP governs the browser only)",
  "www.bodymath.io": "this site ('self')",
};

// ---------------------------------------------------------------- resolver
const v = JSON.parse(read("vercel.json"));
const rules = v.headers || [];
const srcRe = new Map();
const matchSource = (src, p) => {
  if (!srcRe.has(src)) srcRe.set(src, pathToRegexp(src, [], { strict: true, sensitive: true, delimiter: "/" }));
  return srcRe.get(src).test(p);
};
const matchHas = (h, host) => {
  if (h.type !== "host") throw new Error(`headers.test.js handles only host conditions, found ${JSON.stringify(h)}`);
  return new RegExp("^(?:" + h.value + ")$").test(host);
};
const matching = (p, host = SITE) => rules.filter((r) => matchSource(r.source, p) && (r.has || []).every((h) => matchHas(h, host)) &&
  !(r.missing || []).some((h) => matchHas(h, host)));
function resolve(p, host = SITE) {
  const out = {};
  for (const r of matching(p, host)) for (const h of r.headers || []) out[h.key.toLowerCase()] = h.value;
  return out;
}
const parseCsp = (s) => {
  const d = {};
  String(s || "").split(";").map((x) => x.trim()).filter(Boolean).forEach((x) => { const [k, ...vals] = x.split(/\s+/); d[k.toLowerCase()] = vals; });
  return d;
};

// ---------------------------------------------------------------- resolver sanity
console.log("- resolver");
ok(matchSource("/(.*)", "/") && matchSource("/(.*)", "/a/b/"), "/(.*) matches / and nested paths");
ok(!matchSource("/habits", "/habits/") && matchSource("/habits/(.*)", "/habits/"), "strict matching: /habits/ is caught by /habits/(.*), not /habits");
ok(matchHas({ type: "host", value: ALIAS }, ALIAS) && !matchHas({ type: "host", value: ALIAS }, SITE), "host conditions are full matches");

// ---------------------------------------------------------------- the global block
console.log("- global block");
const globals = rules.map((r, i) => ({ r, i })).filter(({ r }) => r.source === "/(.*)" && !r.has && !r.missing);
ok(globals.length === 1, `exactly one "/(.*)" entry without has (${globals.length})`);
ok(globals.length > 0 && globals[0].i === 0, "it is the FIRST headers entry");
const g = {};
((globals[0] || {}).r || { headers: [] }).headers.forEach((h) => { g[h.key.toLowerCase()] = h.value; });
ok(HSTS_ALLOWED.includes(g["strict-transport-security"]), `Strict-Transport-Security is an allowed D14 value (${g["strict-transport-security"]})`);
Object.keys(GLOBAL).forEach((k) => ok(g[k] === GLOBAL[k], `${k}: ${GLOBAL[k]}`));
ok(typeof g["content-security-policy-report-only"] === "string", "Content-Security-Policy-Report-Only is set");
ok(!("content-security-policy" in g), "no site-wide enforced CSP yet (L17 after 14 clean days)");
const hstsCount = (read("vercel.json").match(/Strict-Transport-Security/gi) || []).length;
ok(hstsCount === 1, `the HSTS value is written in exactly one place (${hstsCount})`);

// ---------------------------------------------------------------- the CSP itself
console.log("- CSP (report-only)");
const csp = parseCsp(g["content-security-policy-report-only"]);
const has = (dir, src) => (csp[dir] || []).includes(src);
ok(JSON.stringify(csp["default-src"]) === JSON.stringify(["'self'"]), "default-src 'self'");
ok(has("script-src", "'self'") && has("script-src", "'unsafe-inline'"), "script-src 'self' 'unsafe-inline' (inline scripts: known report-only phase 1 class)");
ok(!has("script-src", "'unsafe-eval'") && !(csp["script-src"] || []).includes("*"), "script-src has no 'unsafe-eval' or wildcard");
ok(["'self'", "blob:", "data:"].every((s) => has("img-src", s)), "img-src 'self' blob: data:");
SUPABASE.forEach((h) => ok(has("connect-src", "https://" + h) && has("connect-src", "wss://" + h), `connect-src has https and wss for ${h}`));
ok(has("script-src", "https://accounts.google.com") && has("frame-src", "https://accounts.google.com") && has("connect-src", "https://accounts.google.com"), "Google sign-in: accounts.google.com in script-src, frame-src, connect-src");
ok(has("script-src", "https://cdn.jsdelivr.net") && has("connect-src", "https://cdn.jsdelivr.net"), "cdn.jsdelivr.net for the photo silhouette library and its wasm");
ok(has("connect-src", "https://storage.googleapis.com"), "storage.googleapis.com for the segmentation model");
ok(has("connect-src", "'self'") && !Object.values(csp).some((vals) => vals.some((s) => /posthog/.test(s))), "analytics stays on the same-origin /ingest proxy ('self'), no PostHog host");
ok(JSON.stringify(csp["frame-ancestors"]) === JSON.stringify(["'none'"]), "frame-ancestors 'none'");
ok(JSON.stringify(csp["object-src"]) === JSON.stringify(["'none'"]), "object-src 'none'");
ok(JSON.stringify(csp["report-uri"]) === JSON.stringify([REPORT_PATH]), `report-uri ${REPORT_PATH}`);
ok(JSON.stringify(csp["report-to"]) === JSON.stringify(["csp"]), "report-to csp (the Reporting-Endpoints group)");
ok(!Object.values(csp).some((vals) => vals.some((s) => s === "*" || s === "https:" || s === "http:")), "no wildcard or scheme-only sources");

// Every https:// host in browser code and functions is either allowed by the CSP or listed as never loaded.
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) files.push(p);
  }
};
walk("assets/js"); walk("api");
const cspHosts = new Set();
Object.values(csp).forEach((vals) => vals.forEach((s) => { const m = /^(?:https|wss):\/\/([^/]+)/.exec(s); if (m) cspHosts.add(m[1]); }));
const found = new Map();
files.forEach((f) => { for (const m of read(f).matchAll(/https:\/\/([A-Za-z0-9.-]+[A-Za-z0-9])/g)) if (!found.has(m[1])) found.set(m[1], f); });
ok(found.size > 0, `scanned ${files.length} files in assets/js and api, ${found.size} distinct https hosts`);
const uncovered = [...found].filter(([h]) => !cspHosts.has(h) && !NOT_LOADED[h]);
ok(uncovered.length === 0, "every https host the code references is in the CSP or in NOT_LOADED" +
  (uncovered.length ? ": " + uncovered.map(([h, f]) => `${h} (${f})`).join(", ") : ""));
ok(found.has("ibuoklisbfeomrtjedui.supabase.co") && found.has("cdn.jsdelivr.net"), "the scan sees the known hosts (production Supabase, jsDelivr)");

// ---------------------------------------------------------------- resolved values per path
console.log("- resolved per path (host " + SITE + ")");
const globalCsp = g["content-security-policy-report-only"];
PUBLIC_PATHS.forEach((p) => ok(resolve(p)["referrer-policy"] === "strict-origin-when-cross-origin", `${p}: Referrer-Policy strict-origin-when-cross-origin`));
["/habits", "/habits/", "/habits/today/", "/body-measurements", "/body-measurements/"].forEach((p) =>
  ok(resolve(p)["referrer-policy"] === "same-origin", `${p}: Referrer-Policy same-origin`));
PUBLIC_PATHS.concat(MEMBER_PATHS, ["/api/health"]).forEach((p) => {
  const r = resolve(p);
  ok(r["content-security-policy-report-only"] === globalCsp && r["x-frame-options"] === "DENY" &&
    r["strict-transport-security"] === g["strict-transport-security"] && r["x-content-type-options"] === "nosniff" &&
    r["permissions-policy"] === GLOBAL["permissions-policy"],
    `${p}: global CSP-Report-Only, X-Frame-Options DENY, HSTS, nosniff and Permissions-Policy all resolve`);
});
ok(resolve("/habits/")["cache-control"] === "no-store, private" && resolve("/habits/")["x-robots-tag"] === "noindex, nofollow", "/habits/: no-store and noindex still apply");
ok(resolve("/body-measurements/")["x-robots-tag"] === "noindex, nofollow", "/body-measurements/: noindex still applies");
ok(!("x-robots-tag" in resolve("/")), "/ on www.bodymath.io carries no X-Robots-Tag");
const aliasRes = resolve("/", ALIAS);
ok(aliasRes["x-robots-tag"] === "noindex" && aliasRes["content-security-policy-report-only"] === globalCsp, `/ on ${ALIAS}: X-Robots-Tag noindex plus the global headers`);

// No later rule weakens the global keys: no member rule removes or replaces CSP-Report-Only, nothing blanks a key.
console.log("- later rules");
const later = rules.filter((r, i) => !(globals[0] && i === globals[0].i));
const isPhotos = (r) => /^\/progress-photos(\/|$)/.test(r.source);
const setsKey = (r, k) => (r.headers || []).some((h) => h.key.toLowerCase() === k);
ok(later.filter((r) => !isPhotos(r) && setsKey(r, "content-security-policy-report-only")).length === 0, "no rule after the global block overrides Content-Security-Policy-Report-Only");
ok(later.every((r) => (r.headers || []).every((h) => !(h.key.toLowerCase() in g) || String(h.value).trim() !== "")), "no rule blanks a global header");
ok(later.every((r) => !setsKey(r, "x-frame-options") || (r.headers.find((h) => h.key.toLowerCase() === "x-frame-options").value === "DENY")), "no rule loosens X-Frame-Options");
ok(later.every((r) => !setsKey(r, "strict-transport-security")), "no rule restates HSTS");
ok(later.every((r) => !setsKey(r, "referrer-policy") || ["same-origin", "no-referrer"].includes(r.headers.find((h) => h.key.toLowerCase() === "referrer-policy").value)), "later Referrer-Policy values only tighten (same-origin or no-referrer)");
ok(rules.every((r) => (r.headers || []).filter((h) => h.key.toLowerCase() === "permissions-policy").length <= 1), "no rule sets Permissions-Policy twice");
const idx = (pred) => rules.findIndex(pred);
const iHabits = idx((r) => r.source === "/habits"), iAlias = idx((r) => r.source === "/(.*)" && r.has), iBody = idx((r) => r.source === "/body-measurements");
ok(iHabits > 0 && iAlias > iHabits && iBody > iAlias, "existing rules keep their order after the global block (/habits, alias rule, /body-measurements)");

// ---------------------------------------------------------------- /progress-photos (F4's rule, when it exists)
console.log("- /progress-photos");
if (rules.some(isPhotos)) {
  const pp = resolve("/progress-photos/");
  const enforced = parseCsp(pp["content-security-policy"]);
  ok(JSON.stringify(enforced["frame-ancestors"]) === JSON.stringify(["'none'"]), "/progress-photos/: enforced Content-Security-Policy with frame-ancestors 'none'");
  ok(JSON.stringify(enforced["report-uri"]) === JSON.stringify([REPORT_PATH]), `/progress-photos/: enforced CSP reports to ${REPORT_PATH}`);
  ok(pp["x-frame-options"] === "DENY", "/progress-photos/: X-Frame-Options DENY");
  ok(pp["referrer-policy"] === "same-origin", "/progress-photos/: Referrer-Policy same-origin");
  const ppMatches = matching("/progress-photos/").filter(isPhotos);
  ok(ppMatches.length === 1, `one /progress-photos rule applies (${ppMatches.length})`);
  ok(typeof pp["permissions-policy"] === "string" && !/,\s*camera=|camera=.*camera=/.test(pp["permissions-policy"]), "/progress-photos/: one Permissions-Policy");
} else {
  console.log("  (no /progress-photos rule in vercel.json yet: F4 adds it, and these checks then run)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
