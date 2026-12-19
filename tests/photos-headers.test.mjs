// The /progress-photos response headers (F4): one header spec owns the page. Resolves vercel.json the way Vercel does
// (every matching rule in order, later same-key values win; path-to-regexp source patterns, via tests/serve-vercel.js)
// and checks the resolved values, and that the CSP's script hash is the sha256 of the page's inline script.
//   node tests/photos-headers.test.mjs          (VERCEL_JSON=<file> checks another copy of vercel.json)
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { resolveHeaders, matchSource } = require("./serve-vercel.js");
const config = JSON.parse(readFileSync(process.env.VERCEL_JSON || path.join(ROOT, "vercel.json"), "utf8"));
const PP = "camera=(self), microphone=(), geolocation=(), payment=()";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// a request as Vercel sees it: path, host
const req = (host) => ({ headers: { host: host || "www.bodymath.io" } });
const resolved = (p, cfg = config, host) => resolveHeaders(cfg, req(host), new URL(p, "https://www.bodymath.io"));
const all = (hs, key) => hs.filter((h) => h.key.toLowerCase() === key.toLowerCase());
const one = (hs, key) => { const a = all(hs, key); return a.length === 1 ? a[0].value : null; };
const directives = (csp) => Object.fromEntries(String(csp || "").split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const [n, ...v] = d.split(/\s+/); return [n.toLowerCase(), v]; }));

// the page's inline scripts (no src), hashed the way browsers hash them for CSP
const html = readFileSync(path.join(ROOT, "progress-photos/index.html"), "utf8");
const inline = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)].filter((m) => !(m[1] && /\bsrc\s*=/i.test(m[1]))).map((m) => "'sha256-" + createHash("sha256").update(m[2], "utf8").digest("base64") + "'");

const photoRules = (config.headers || []).filter((r) => matchSource(r.source, "/progress-photos") || matchSource(r.source, "/progress-photos/"))
  .filter((r) => !matchSource(r.source, "/some-other-page/"));   // not the site-wide rules
ok(photoRules.length >= 1 && photoRules.length <= 2 && photoRules.every((r) => !r.has && !r.missing),
  "one header spec owns /progress-photos: one rule for /progress-photos and one for /progress-photos/(.*) (or one pattern for both), with no has/missing conditions (" + photoRules.map((r) => r.source).join(", ") + ")");
ok(photoRules.length === 2 ? JSON.stringify(photoRules[0].headers) === JSON.stringify(photoRules[1].headers) : photoRules.length === 1,
  "the /progress-photos and /progress-photos/(.*) rules send exactly the same headers");
const idx = (r) => config.headers.indexOf(r);
const globals = (config.headers || []).filter((r) => r.source === "/(.*)");
ok(photoRules.length > 0 && globals.every((g) => photoRules.every((r) => idx(r) > idx(g))), "the photo rules come after every site-wide '/(.*)' rule, so their values win");
ok(photoRules.length > 0 && photoRules.every((r) => !r.headers.some((h) => /^content-security-policy-report-only$/i.test(h.key))), "the photo rules never set Content-Security-Policy-Report-Only (the site-wide report-only policy stays as it is)");

ok(inline.length >= 1, "progress-photos/index.html has its inline loader script (" + inline.length + " inline script" + (inline.length === 1 ? "" : "s") + ")");
for (const p of ["/progress-photos", "/progress-photos/", "/progress-photos/index.html"]) {
  const hs = resolved(p), csp = one(hs, "Content-Security-Policy"), d = directives(csp);
  const script = d["script-src"] || [];
  ok(all(hs, "Content-Security-Policy").length === 1 && csp !== null, p + ": exactly one Content-Security-Policy, enforced");
  ok((d["frame-ancestors"] || []).join(" ") === "'none'" && (d["report-uri"] || []).join(" ") === "/api/monitor/csp" && (d["report-to"] || []).join(" ") === "csp",
    p + ": the CSP has frame-ancestors 'none', report-uri /api/monitor/csp and report-to csp");
  ok(inline.length > 0 && inline.every((h) => script.includes(h)), p + ": the CSP's script-src has the sha256 of every inline script in progress-photos/index.html (" + inline.join(" ") + ")");
  const hashes = script.filter((s) => /^'sha(256|384|512)-/.test(s));
  ok(hashes.length > 0 && hashes.every((h) => inline.includes(h)), p + ": every script hash in the CSP matches an inline script on the page (none stale)");
  ok(script.includes("'self'") && script.includes("'wasm-unsafe-eval'") && !script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'") && !script.some((s) => /^(https?:|\*)/.test(s) && !/^https:\/\/accounts\.google\.com$/.test(s)),
    p + ": script-src is 'self', the inline hash and 'wasm-unsafe-eval' (MediaPipe), with no 'unsafe-inline', no 'unsafe-eval' and no CDN");
  ok((d["default-src"] || []).join(" ") === "'self'" && (d["object-src"] || []).join(" ") === "'none'" && (d["base-uri"] || []).join(" ") === "'none'" && (d["form-action"] || []).join(" ") === "'self'",
    p + ": default-src 'self', object-src 'none', base-uri 'none', form-action 'self'");
  ok(["https://*.supabase.co", "wss://*.supabase.co"].every((s) => (d["connect-src"] || []).includes(s)) && ["blob:", "data:", "https://*.supabase.co"].every((s) => (d["img-src"] || []).includes(s)),
    p + ": connect-src allows the Supabase hosts (https and wss) and img-src allows blob:, data: and the Supabase hosts (signed photo links)");
  ok((d["worker-src"] || []).join(" ") === "'self' blob:" && (d["media-src"] || []).join(" ") === "'self' blob: mediastream:", p + ": worker-src 'self' blob: and media-src 'self' blob: mediastream:");
  ok(one(hs, "Permissions-Policy") === PP, p + ": one Permissions-Policy, '" + PP + "'");
  ok(one(hs, "Reporting-Endpoints") === 'csp="/api/monitor/csp"', p + ": Reporting-Endpoints defines the csp group the CSP's report-to names, at /api/monitor/csp");
  ok(one(hs, "X-Frame-Options") === "DENY" && one(hs, "Referrer-Policy") === "same-origin" && one(hs, "X-Content-Type-Options") === "nosniff" && one(hs, "X-Robots-Tag") === "noindex, nofollow",
    p + ": X-Frame-Options DENY, Referrer-Policy same-origin, X-Content-Type-Options nosniff, X-Robots-Tag 'noindex, nofollow'");
  ok(all(hs, "Content-Security-Policy-Report-Only").every((h) => !photoRules.some((r) => r.headers.some((x) => x.key === h.key && x.value === h.value))), p + ": no Content-Security-Policy-Report-Only comes from the photo rules");
}

// the photo rule leaves every other page alone
for (const p of ["/", "/profile/", "/progress-photos-old/", "/body-measurements/"]) {
  ok(!all(resolved(p), "Content-Security-Policy").length, p + ": no enforced Content-Security-Policy from the photo rule");
}

// with the site-wide block (X5, C16) in front: the photo values still win, and the site-wide report-only policy stays
const withGlobal = Object.assign({}, config, { headers: [{ source: "/(.*)", headers: [
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Permissions-Policy", value: PP }, { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy-Report-Only", value: "frame-ancestors 'none'; report-uri /api/monitor/csp; report-to csp" }] }].concat(config.headers || []) });
{
  const hs = resolved("/progress-photos/", withGlobal);
  ok(one(hs, "Referrer-Policy") === "same-origin" && one(hs, "Permissions-Policy") === PP && all(hs, "Content-Security-Policy").length === 1 && /frame-ancestors 'none'/.test(one(hs, "Content-Security-Policy")),
    "with a site-wide '/(.*)' block first: /progress-photos/ still resolves to Referrer-Policy same-origin, one Permissions-Policy and one enforced CSP");
  // the site-wide report-only policy (X5's global rule, once it is in vercel.json) reaches /progress-photos/ unchanged:
  // the photo rules never set or override that key
  const real = (config.headers || []).find((r) => r.source === "/(.*)" && !r.has && (r.headers || []).some((h) => h.key === "Content-Security-Policy-Report-Only"));
  const want = real ? real.headers.find((h) => h.key === "Content-Security-Policy-Report-Only").value : "frame-ancestors 'none'; report-uri /api/monitor/csp; report-to csp";
  const got = real ? one(resolved("/progress-photos/"), "Content-Security-Policy-Report-Only") : one(hs, "Content-Security-Policy-Report-Only");
  ok(got === want, "with a site-wide '/(.*)' block first: its Content-Security-Policy-Report-Only is kept on /progress-photos/, not removed or overridden" + (real ? " (the real global rule)" : ""));
}

// the resolver itself (tests/serve-vercel.js): later same-key values win, keys case-insensitive, has: host honoured
{
  const cfg = { headers: [{ source: "/(.*)", headers: [{ key: "X-A", value: "1" }] }, { source: "/x/(.*)", headers: [{ key: "x-a", value: "2" }] },
    { source: "/(.*)", has: [{ type: "host", value: "trainbloom-calculators.vercel.app" }], headers: [{ key: "X-B", value: "alias" }] }] };
  const a = resolved("/x/y", cfg), b = resolved("/z", cfg), c = resolved("/z", cfg, "trainbloom-calculators.vercel.app");
  ok(one(a, "X-A") === "2" && one(b, "X-A") === "1" && !one(b, "X-B") && one(c, "X-B") === "alias", "serve-vercel resolver: a later rule's value for the same key wins (case-insensitive), and a has: host rule applies only on that host");
}

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
