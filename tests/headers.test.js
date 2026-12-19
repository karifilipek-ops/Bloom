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
ok(!/accounts\.google\.com/.test(g["content-security-policy-report-only"] || ""), "Google sign-in is a top-level redirect (One Tap was removed, P1): accounts.google.com is in no CSP directive");
// the photo silhouette's library, wasm and model are self-hosted under /assets/vendor/mediapipe (F4): no CDN host
ok(!Object.values(csp).some((vals) => vals.some((s) => /cdn\.jsdelivr\.net|storage\.googleapis\.com/.test(s))), "no cdn.jsdelivr.net or storage.googleapis.com: the photo silhouette library, wasm and model are served from bodymath.io");
ok(has("connect-src", "'self'") && !Object.values(csp).some((vals) => vals.some((s) => /posthog/.test(s))), "analytics stays on the same-origin /ingest proxy ('self'), no PostHog host");
ok(JSON.stringify(csp["frame-ancestors"]) === JSON.stringify(["'none'"]), "frame-ancestors 'none'");
ok(JSON.stringify(csp["object-src"]) === JSON.stringify(["'none'"]), "object-src 'none'");
ok(JSON.stringify(csp["report-uri"]) === JSON.stringify([REPORT_PATH]), `report-uri ${REPORT_PATH}`);
ok(JSON.stringify(csp["report-to"]) === JSON.stringify(["csp"]), "report-to csp (the Reporting-Endpoints group)");
ok(!Object.values(csp).some((vals) => vals.some((s) => s === "*" || s === "https:" || s === "http:")), "no wildcard or scheme-only sources");

// ---------------------------------------------------------------- what the code references, both directions
// Sources: every .js/.mjs under assets/js and api, plus every served *.html (tracked, not excluded by .vercelignore): its
// inline <script> bodies and the src/href of tags that load something. Patterns: https:// and wss:// hosts, protocol-
// relative "//host" (after a quote, "(", "=" or url( ), http:// hosts, and URLs built from strings ("https://" + x,
// `https://${x}`), whose host the scan cannot see. Forward: every host is in the CSP or NOT_LOADED (http:// hosts must
// be in NOT_LOADED: the CSP lists no http sources), and every string-built URL is listed in STRING_BUILT. Reverse:
// every host in the CSP is referenced by the code or listed in CSP_EXTRA, so the allowlist cannot grow silently.
console.log("- hosts the code references");
const HOST = "[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*[A-Za-z0-9]";
const URL_PATTERNS = [
  ["https", new RegExp("https://(" + HOST + ")", "g")],
  ["wss", new RegExp("wss://(" + HOST + ")", "g")],
  ["protocol-relative", new RegExp("(?:[\"'`(=]|url\\()\\s*//(" + HOST.replace("*", "+") + ")", "g")],
  ["http", new RegExp("http://(" + HOST + ")", "g")],
];
const BUILT = /["'`]\s*(?:https?|wss?):\/\/\s*["'`]\s*\+|`(?:https?|wss?):\/\/\$\{/g;
// Hosts the code names but the browser never loads from, so the CSP does not list them (each with its reason).
// Anything not here and not in the CSP fails: a new third party cannot be added silently.
const NOT_LOADED = {
  "cdn.jsdelivr.net": "only an example of a third-party script host in a monitor.js comment (the photo silhouette is self-hosted)",
  "schema.org": "JSON-LD @context value",
  "www.w3.org": "XML/SVG namespace",
  "www.instagram.com": "profile link",
  "www.tiktok.com": "profile link (JSON-LD sameAs)",
  "openstax.org": "source links in the muscle map",
  "dsld.od.nih.gov": "label links in Supplement Check",
  "github.com": "documentation links in vendored error text",
  "developer.mozilla.org": "documentation link in vendored error text",
  "us.posthog.com": "PostHog ui_host (links to the PostHog app; data goes through the same-origin /ingest proxy)",
  "api.github.com": "server-side fetch in api/ (CSP governs the browser only)",
  "www.bodymath.io": "this site ('self')",
  "localhost": "vendored supabase-js default URL, replaced by the project URL when the client is created",
};
// Files that build a URL from strings, with how many such places and why the host is covered. Empty today.
const STRING_BUILT = {};
// CSP hosts no file names, each with its reason.
const CSP_EXTRA = {
  "ybhxqpeylfomfprdbkud.supabase.co": "staging project: its URL reaches the browser at runtime from /api/habits/env (Preview deployments)",
};

function scanText(text) {
  const hosts = new Map(); // host -> Set of kinds
  for (const [kind, re] of URL_PATTERNS) for (const m of text.matchAll(re)) {
    const h = m[1].toLowerCase();
    if (!hosts.has(h)) hosts.set(h, new Set());
    hosts.get(h).add(kind);
  }
  return { hosts, built: (text.match(BUILT) || []).length };
}
const LOADING_ATTR = /<(?:script|img|iframe|source|video|audio|embed|track)\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)|<link\b(?=[^>]*\brel\s*=\s*["']?(?:stylesheet|preload|modulepreload|prefetch|preconnect|dns-prefetch|icon|manifest))[^>]*?\bhref\s*=\s*["']?([^"'\s>]+)/gi;
function servedHtmlText(html) {
  const parts = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) if (!/\bsrc\s*=/i.test(m[1])) parts.push(m[2]);
  for (const m of html.matchAll(LOADING_ATTR)) parts.push('"' + (m[1] || m[2]) + '"');
  return parts.join("\n");
}

// Scanner self-checks: each pattern is caught, so a weakened regex fails here and not silently.
{
  const t = scanText(`a="//evil.example.com/x.js"; b=url(//cdn.example.net/f.woff); c='http://plain.example.org/'; d=wss://ws.example.io; e = "https://" + host; f = \`https://\${host}/p\`; // just a comment //not.a.host`);
  ok(t.hosts.get("evil.example.com")?.has("protocol-relative") && t.hosts.get("cdn.example.net")?.has("protocol-relative"), "scanner: protocol-relative //host in quotes and url() is caught");
  ok(t.hosts.get("plain.example.org")?.has("http"), "scanner: http:// host is caught");
  ok(t.hosts.get("ws.example.io")?.has("wss"), "scanner: wss:// host is caught");
  ok(t.built === 2, `scanner: "https://" + x and \`https://\${x}\` are counted as string-built URLs (${t.built})`);
  ok(!t.hosts.has("not.a.host"), "scanner: a // comment is not a protocol-relative URL");
  const h = scanText(servedHtmlText(`<script type="application/ld+json">{"u":"https://inline.example.com"}</script><script src="//ext.example.com/a.js"></script><img src="http://img.example.com/a.png"><a href="https://link.example.com">x</a><script>fetch("//api.example.com")</script>`));
  ok(h.hosts.has("inline.example.com") && h.hosts.has("api.example.com"), "scanner: inline <script> bodies of HTML are scanned");
  ok(h.hosts.has("ext.example.com") && h.hosts.has("img.example.com"), "scanner: src of loading tags in HTML is scanned");
  ok(!h.hosts.has("link.example.com"), "scanner: plain <a href> links are not loads");
}

// .vercelignore (gitignore subset): "name" / "name/" match that path segment anywhere, "a/b/" is anchored at the root.
const ignorePatterns = read(".vercelignore").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
ignorePatterns.forEach((pt) => { if (/[*?[!\\]/.test(pt)) throw new Error(`headers.test.js: .vercelignore pattern "${pt}" needs glob support here`); });
const vercelIgnored = (f) => ignorePatterns.some((pt) => {
  const dirOnly = pt.endsWith("/"), body = pt.replace(/^\/|\/$/g, ""), segs = f.split("/");
  if (body.includes("/")) return f === body ? !dirOnly : f.startsWith(body + "/");
  return segs.some((s, i) => s === body && (i < segs.length - 1 || !dirOnly));
});
ok(vercelIgnored("tools/tiny/index.html") && vercelIgnored("docs/x.html") && vercelIgnored("supplement-check/docs/a.html") &&
  !vercelIgnored("supplement-check/index.html") && !vercelIgnored("index.html"), ".vercelignore matcher: tools/, docs/, supplement-check/docs/ excluded; pages kept");

const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) files.push(p);
  }
};
walk("assets/js"); walk("api");
const htmlFiles = require("child_process").execFileSync("git", ["ls-files", "-z", "--", "*.html"], { cwd: ROOT }).toString()
  .split("\0").filter(Boolean).filter((f) => !vercelIgnored(f));
ok(htmlFiles.includes("index.html") && !htmlFiles.some((f) => f.startsWith("tools/") || f.startsWith("docs/")), `served HTML: ${htmlFiles.length} files (.vercelignore exclusions respected)`);

const cspHosts = new Set();
Object.values(csp).forEach((vals) => vals.forEach((s) => { const m = /^(?:https|wss):\/\/([^/:]+)/.exec(s); if (m) cspHosts.add(m[1].toLowerCase()); }));
const found = new Map(); // host -> { kinds, file }
const builtIn = {};
const scanFile = (f, text) => {
  const r = scanText(text);
  for (const [h, kinds] of r.hosts) {
    if (!found.has(h)) found.set(h, { kinds: new Set(), file: f });
    kinds.forEach((k) => found.get(h).kinds.add(k));
  }
  if (r.built) builtIn[f] = r.built;
};
files.forEach((f) => scanFile(f, read(f)));
htmlFiles.forEach((f) => scanFile(f, servedHtmlText(read(f))));
ok(found.size > 0, `scanned ${files.length} files in assets/js and api and ${htmlFiles.length} served HTML files, ${found.size} distinct hosts`);
const uncovered = [...found].filter(([h, x]) => !NOT_LOADED[h] && (x.kinds.has("http") || !cspHosts.has(h)));
ok(uncovered.length === 0, "every host the code references (https, wss, //host, http) is in the CSP or in NOT_LOADED (http only via NOT_LOADED)" +
  (uncovered.length ? ": " + uncovered.map(([h, x]) => `${h} [${[...x.kinds].join(",")}] (${x.file})`).join(", ") : ""));
const builtBad = Object.keys(builtIn).filter((f) => !STRING_BUILT[f] || STRING_BUILT[f].count !== builtIn[f])
  .concat(Object.keys(STRING_BUILT).filter((f) => !builtIn[f]));
ok(builtBad.length === 0, "every string-built URL is listed in STRING_BUILT with its count and reason" +
  (builtBad.length ? ": " + builtBad.map((f) => `${f} (${builtIn[f] || 0} found, ${(STRING_BUILT[f] || {}).count || 0} listed)`).join(", ") : ""));
ok(Object.values(STRING_BUILT).every((x) => typeof x.reason === "string" && x.reason.length > 10), "every STRING_BUILT entry has a reason");
ok(found.has("ibuoklisbfeomrtjedui.supabase.co") && found.has("cdn.jsdelivr.net"), "the scan sees the known hosts (production Supabase, jsDelivr)");

console.log("- CSP hosts the code uses (reverse)");
const unused = [...cspHosts].filter((h) => !found.has(h) && !CSP_EXTRA[h]);
ok(unused.length === 0, "every CSP host is referenced by the code or listed in CSP_EXTRA with a reason" + (unused.length ? ": " + unused.join(", ") : ""));
const staleExtra = Object.keys(CSP_EXTRA).filter((h) => !cspHosts.has(h) || found.has(h));
ok(staleExtra.length === 0, "CSP_EXTRA lists only CSP hosts the code does not name" + (staleExtra.length ? ": " + staleExtra.join(", ") : ""));
ok(Object.values(CSP_EXTRA).every((r) => typeof r === "string" && r.length > 10), "every CSP_EXTRA entry has a reason");
const contradict = Object.keys(NOT_LOADED).filter((h) => cspHosts.has(h));
ok(contradict.length === 0, "no NOT_LOADED host is also allowed by the CSP" + (contradict.length ? ": " + contradict.join(", ") : ""));
const staleNot = Object.keys(NOT_LOADED).filter((h) => !found.has(h));
ok(staleNot.length === 0, "every NOT_LOADED host is still referenced (stale entries removed)" + (staleNot.length ? ": " + staleNot.join(", ") : ""));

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
ok(rules.filter((r) => !isPhotos(r) && setsKey(r, "content-security-policy")).length === 0,
  "no rule other than F4's /progress-photos rule sets an enforced Content-Security-Policy (site-wide enforcement is L17)");
ok(resolve("/progress-photos/")["content-security-policy-report-only"] === globalCsp &&
  resolve("/progress-photos")["content-security-policy-report-only"] === globalCsp,
  "/progress-photos/: the resolved Content-Security-Policy-Report-Only is the global value (no rule replaces or removes it)");
ok(later.every((r) => (r.headers || []).every((h) => !(h.key.toLowerCase() in g) || String(h.value).trim() !== "")), "no rule blanks a global header");
ok(later.every((r) => !setsKey(r, "x-frame-options") || (r.headers.find((h) => h.key.toLowerCase() === "x-frame-options").value === "DENY")), "no rule loosens X-Frame-Options");
ok(later.every((r) => !setsKey(r, "strict-transport-security")), "no rule restates HSTS");
ok(later.every((r) => !setsKey(r, "referrer-policy") || ["same-origin", "no-referrer"].includes(r.headers.find((h) => h.key.toLowerCase() === "referrer-policy").value)), "later Referrer-Policy values only tighten (same-origin or no-referrer)");
ok(rules.every((r) => (r.headers || []).filter((h) => h.key.toLowerCase() === "permissions-policy").length <= 1), "no rule sets Permissions-Policy twice");
const idx = (pred) => rules.findIndex(pred);
const iHabits = idx((r) => r.source === "/habits"), iAlias = idx((r) => r.source === "/(.*)" && r.has), iBody = idx((r) => r.source === "/body-measurements");
ok(iHabits > 0 && iAlias > iHabits && iBody > iAlias, "existing rules keep their order after the global block (/habits, alias rule, /body-measurements)");

// ---------------------------------------------------------------- /progress-photos (F4's rule, when it exists)
// The photo rule's own header assertions live in tests/photos-headers.test.mjs; this section only checks how it sits among the others.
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

// ---------------------------------------------------------------- member pages (P8)
console.log("- member pages (P8)");
ok(matchSource("/habits/(.*)", "/habits/sw.js") && matchSource("/habits/(.*)", "/habits/") && !matchSource("/habits", "/habits/x"), "matcher: /habits/(.*) matches /habits/sw.js and /habits/; /habits doesn't match /habits/x");
const P8_PATHS = ["/profile", "/profile/", "/profile/character/", "/trending-weight-tracker", "/trending-weight-tracker/", "/habits", "/habits/",
  "/progress-photos", "/progress-photos/", "/body-measurements", "/body-measurements/"];
P8_PATHS.forEach((p) => {
  const r = resolve(p);
  const fa = (k) => JSON.stringify(parseCsp(r[k])["frame-ancestors"] || null) === JSON.stringify(["'none'"]);
  const photosPending = /^\/progress-photos/.test(p) && !rules.some(isPhotos);
  ok(r["x-frame-options"] === "DENY" && fa("content-security-policy-report-only") && (!r["content-security-policy"] || fa("content-security-policy")) &&
    (photosPending || r["referrer-policy"] === "same-origin"),
    `${p}: X-Frame-Options DENY, Referrer-Policy same-origin, CSP frame-ancestors 'none'` + (photosPending ? " (Referrer-Policy: F4 rule not in vercel.json yet)" : ""));
});
const memberRule = (r) => /^\/(profile|trending-weight-tracker)(\/|$)/.test(r.source);
ok(later.filter(memberRule).every((r) => !setsKey(r, "x-frame-options") && !setsKey(r, "content-security-policy") && !setsKey(r, "content-security-policy-report-only")),
  "no rule after the global block sets X-Frame-Options or a CSP key on /profile or /trending-weight-tracker paths");
ok(["/profile", "/profile/(.*)", "/trending-weight-tracker", "/trending-weight-tracker/(.*)"].every((src) => rules.some((r) => r.source === src && !r.has && setsKey(r, "referrer-policy"))),
  "P8's four member Referrer-Policy rules exist (/profile, /profile/(.*), /trending-weight-tracker, /trending-weight-tracker/(.*))");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
