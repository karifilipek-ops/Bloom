// Security headers in vercel.json, resolved the way Vercel applies them.
//   node tests/headers.test.js
// Vercel runs every `headers` rule whose `source` (a path-to-regexp pattern, matched strictly and case-sensitively)
// and whose `has` conditions match the request, in array order; when two matching rules set the same key, the later
// one wins. This test resolves the headers per path that way, for the live host www.bodymath.io (rules whose `has`
// host doesn't match it are skipped), and checks the RESOLVED values.
//   - The global block (source '/(.*)', no `has`) comes FIRST: HSTS, nosniff, Referrer-Policy
//     strict-origin-when-cross-origin, Permissions-Policy, X-Frame-Options DENY, Reporting-Endpoints and
//     Content-Security-Policy-Report-Only with frame-ancestors 'none'. It is the only source of X-Frame-Options and the
//     CSP keys.
//   - Member pages resolve to X-Frame-Options DENY, Referrer-Policy same-origin and a CSP containing
//     frame-ancestors 'none'; no later rule sets X-Frame-Options or a CSP key on /profile or /trending-weight-tracker.
// Cache-Control, X-Robots-Tag and Content-Type legitimately differ by path and are not asserted here.
"use strict";
const fs = require("fs");
const path = require("path");
const { pathToRegexp } = require("path-to-regexp");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const RULES = vercel.headers || [];

// HSTS per decision D14 (default A): no includeSubDomains or preload until every bodymath.io subdomain is confirmed
// to serve HTTPS. Change this constant and vercel.json together.
const HSTS = "max-age=63072000";
const GLOBAL = {
  "strict-transport-security": HSTS,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=()",
  "x-frame-options": "DENY",
  "reporting-endpoints": 'csp="/api/monitor/csp"',
};
const LIVE = "www.bodymath.io";
const FRAMING = ["x-frame-options", "content-security-policy", "content-security-policy-report-only"];

// --- the matcher (path-to-regexp 6.x, as Vercel documents for `source`) ---
const re = (source) => pathToRegexp(source, [], { strict: true, sensitive: true, delimiter: "/" });
const matches = (source, p) => re(source).test(p);
const hostOk = (rule, host) => {
  for (const c of rule.has || []) {
    if (c.type !== "host") return false;                      // header, cookie and query conditions: not a plain page view
    if (!new RegExp("^(?:" + c.value + ")$").test(host)) return false;
  }
  for (const c of rule.missing || []) if (c.type === "host" && new RegExp("^(?:" + c.value + ")$").test(host)) return false;
  return true;
};
// resolved headers for a path: lower-cased key -> value, last matching rule wins
function resolve(p, host = LIVE) {
  const out = {};
  for (const rule of RULES) {
    if (!matches(rule.source, p) || !hostOk(rule, host)) continue;
    for (const { key, value } of rule.headers) out[key.toLowerCase()] = value;
  }
  return out;
}

// matcher self-test
ok(matches("/habits/(.*)", "/habits/sw.js") && matches("/habits/(.*)", "/habits/"), "matcher: '/habits/(.*)' matches '/habits/sw.js' and '/habits/'");
ok(!matches("/habits", "/habits/x") && !matches("/habits", "/habits/") && matches("/habits", "/habits"), "matcher: '/habits' matches only '/habits' (not '/habits/x' or '/habits/')");
ok(matches("/(.*)", "/") && matches("/(.*)", "/profile/character/") && !matches("/Profile", "/profile"), "matcher: '/(.*)' matches every path; matching is case-sensitive");
ok(resolve("/", "trainbloom-calculators.vercel.app")["x-robots-tag"] === "noindex" && resolve("/", LIVE)["x-robots-tag"] === undefined,
  "matcher: a rule whose `has` host doesn't match www.bodymath.io is skipped (the alias's noindex applies only to the alias)");
let compiles = true;
for (const r of RULES) { try { re(r.source); } catch (e) { compiles = false; console.log("    cannot compile source " + r.source + ": " + e.message); } }
ok(compiles && RULES.length > 0, "every headers source compiles with path-to-regexp (" + RULES.length + " rules)");

// --- the global block ---
const first = RULES[0] || {};
const firstKeys = Object.fromEntries((first.headers || []).map((h) => [h.key.toLowerCase(), h.value]));
ok(first.source === "/(.*)" && !first.has && !first.missing, "the FIRST headers rule is the global block: source '/(.*)' with no `has`");
for (const [k, v] of Object.entries(GLOBAL)) ok(firstKeys[k] === v, `global block: ${k}: ${v}` + (firstKeys[k] !== v ? ` (found ${JSON.stringify(firstKeys[k])})` : ""));
const csp = firstKeys["content-security-policy-report-only"] || firstKeys["content-security-policy"] || "";
ok(/(^|;)\s*frame-ancestors 'none'\s*(;|$)/.test(csp) && /report-uri \/api\/monitor\/csp/.test(csp) && /report-to csp/.test(csp),
  "global block: a CSP (report-only until it is enforced) with frame-ancestors 'none', report-uri /api/monitor/csp and report-to csp");
ok(RULES.filter((r) => r.source === "/(.*)" && !r.has).length === 1, "there is exactly one global block");
const hstsAll = RULES.flatMap((r) => r.headers.filter((h) => h.key.toLowerCase() === "strict-transport-security"));
ok(hstsAll.length === 1 && !/includeSubDomains|preload/i.test(hstsAll[0].value), "HSTS is set once, without includeSubDomains or preload (D14 default)");
ok(RULES.slice(1).every((r) => !r.headers.some((h) => ["permissions-policy", "strict-transport-security", "reporting-endpoints"].includes(h.key.toLowerCase()))),
  "no later rule sets Permissions-Policy, HSTS or Reporting-Endpoints");

// --- resolved values on ordinary pages ---
for (const p of ["/", "/calorie-calculator-tdee/", "/privacy/", "/api/habits/env"]) {
  const r = resolve(p);
  ok(r["x-frame-options"] === "DENY" && r["referrer-policy"] === "strict-origin-when-cross-origin" && r["strict-transport-security"] === HSTS
    && r["x-content-type-options"] === "nosniff" && /frame-ancestors 'none'/.test(r["content-security-policy-report-only"] || r["content-security-policy"] || ""),
    `${p}: DENY, strict-origin-when-cross-origin, HSTS, nosniff, frame-ancestors 'none'`);
}

// --- member pages: can't be framed, referrer stays on the site ---
const MEMBER = ["/profile", "/profile/", "/profile/character/", "/trending-weight-tracker", "/trending-weight-tracker/",
  "/habits", "/habits/", "/progress-photos", "/progress-photos/", "/body-measurements", "/body-measurements/"];
// /progress-photos gets its Referrer-Policy from the photos part's own rule (F1/F4); until that rule is in vercel.json
// only the global keys are checked there.
const photosRule = RULES.some((r, i) => i > 0 && /^\/progress-photos/.test(r.source) && r.headers.some((h) => h.key.toLowerCase() === "referrer-policy"));
for (const p of MEMBER) {
  const r = resolve(p);
  const cspKeys = ["content-security-policy-report-only", "content-security-policy"].filter((k) => r[k] !== undefined);
  const framing = r["x-frame-options"] === "DENY" && cspKeys.length > 0 && cspKeys.every((k) => /(^|;)\s*frame-ancestors 'none'\s*(;|$)/.test(r[k]));
  const photos = /^\/progress-photos/.test(p) && !photosRule;
  ok(framing && (photos || r["referrer-policy"] === "same-origin"),
    `${p}: X-Frame-Options DENY, frame-ancestors 'none' in every CSP key` + (photos ? " (Referrer-Policy: waiting for the photos rule)" : ", Referrer-Policy same-origin")
    + (framing && (photos || r["referrer-policy"] === "same-origin") ? "" : ` (resolved ${JSON.stringify(r)})`));
}
const late = RULES.map((r, i) => ({ r, i })).filter(({ r, i }) => i > 0
  && ["/profile", "/profile/", "/profile/x/", "/trending-weight-tracker", "/trending-weight-tracker/", "/trending-weight-tracker/x"].some((p) => matches(r.source, p))
  && r.headers.some((h) => FRAMING.includes(h.key.toLowerCase())));
ok(late.length === 0, "no rule after the global block sets X-Frame-Options or a CSP key on /profile or /trending-weight-tracker paths"
  + (late.length ? " (" + late.map(({ r, i }) => "#" + i + " " + r.source).join(", ") + ")" : ""));
ok(RULES.slice(1).every((r) => !r.headers.some((h) => h.key.toLowerCase() === "x-frame-options")), "X-Frame-Options comes only from the global block");
for (const s of ["/profile", "/profile/(.*)", "/trending-weight-tracker", "/trending-weight-tracker/(.*)"]) {
  const i = RULES.findIndex((r) => r.source === s && !r.has);
  ok(i > 0 && RULES[i].headers.length === 1 && RULES[i].headers[0].key === "Referrer-Policy" && RULES[i].headers[0].value === "same-origin",
    `member rule '${s}': after the global block, Referrer-Policy same-origin only`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
