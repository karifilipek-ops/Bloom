// The error monitor is the first script on every public page (X4): every file from
// `git ls-files '*.html' ':!tools/**' ':!lab/**' ':!supabase/**'` (supabase/ holds email templates, not site pages) loads <script src="/assets/js/monitor.js"></script> exactly once,
// in the <head>, as its first <script> element (before the fade-in inline script, handoff.js and /api/habits/env),
// as a plain synchronous script. Also checks monitor.js itself stands alone and keeps the payload schema the server
// reads. No browser, no network. Run: node tests/monitor-order.test.js
"use strict";
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const TAG = '<script src="/assets/js/monitor.js"></script>';
let pages;
try {
  pages = execFileSync("git", ["ls-files", "*.html", ":!tools/**", ":!lab/**", ":!supabase/**"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
} catch (e) { console.log("FAIL git ls-files failed: " + e.message); process.exit(1); }
pages = pages.filter((f) => fs.existsSync(path.join(ROOT, f)));

console.log("1. monitor.js is the first <script> in the <head> of every public page");
ok(pages.length >= 20, "found " + pages.length + " public HTML pages");
for (const f of pages) {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/<!--[\s\S]*?-->/g, (c) => " ".repeat(c.length));
  const first = /<script\b[^>]*>/i.exec(html);
  const headEnd = html.search(/<\/head>/i);
  const count = html.split(TAG).length - 1;
  ok(first && first[0] + "</script>" === TAG && html.startsWith(TAG, first.index), f + ": the first <script> element is " + TAG + (first ? "" : " (no script found)") + (first && first[0] + "</script>" !== TAG ? " (found " + first[0] + ")" : ""));
  ok(first && headEnd > first.index, f + ": it is inside <head>");
  ok(count === 1, f + ": loaded exactly once (" + count + ")");
}

console.log("2. monitor.js stands alone and keeps the server's payload schema");
const src = fs.readFileSync(path.join(ROOT, "assets/js/monitor.js"), "utf8");
const code = src.replace(/^\s*\/\/.*$/gm, "");
ok(!/\b(BMAuth|BMMembers|BMFetchAll|posthog|supabase|require\(|import\s)/.test(code), "no dependency on any other script (no BMAuth, posthog, supabase, imports)");
ok(/["']\/api\/monitor\/report["']/.test(code), "posts to /api/monitor/report");
ok(/sendBeacon/.test(code) && /keepalive:\s*true/.test(code) && /application\/json/.test(code), "sendBeacon with an application/json Blob, fetch keepalive fallback");
ok(!/notrack/.test(code), "not affected by ?notrack (operational data)");
for (const k of ["kind", "message", "source", "line", "path", "area", "signed_in"]) ok(new RegExp("\\b" + k + ":").test(code), "payload field " + k);
for (const k of ["error", "unhandledrejection", "securitypolicyviolation"]) ok(new RegExp('addEventListener\\("' + k + '"').test(code), "listens to " + k);
ok(/window\.BMReport\s*=/.test(code), "exposes window.BMReport");

console.log("3. analytics.js sends no errors (errors go only through monitor.js)");
const an = fs.readFileSync(path.join(ROOT, "assets/js/analytics.js"), "utf8");
// The only onerror allowed is the empty one on PostHog's own script element (an optional load: blocked by content
// blockers, so it must not reach client_errors); no window-level error or rejection handler.
const anNoLoader = an.replace(/\bs\.onerror = function \(\) \{\};/, "");
ok(!/addEventListener\(\s*["'](error|unhandledrejection)["']/.test(an) && !/\bonerror\b|onunhandledrejection/.test(anNoLoader), "analytics.js registers no error or unhandledrejection listener");
ok(/\bs\.src = "\/ingest\/static\/array\.js";\s*\n\s*s\.onerror = function \(\) \{\};/.test(an), "the PostHog library load has an empty onerror of its own (quiet when blocked)");
ok(!/\$exception|captureException|capture_exceptions/.test(an), "analytics.js sends no $exception");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
