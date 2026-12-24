// Static checks for the ops wiring (no database, no network):
//   - vercel.json has exactly one "functions" block with every function limit, and every listed file exists
//   - /api/health is the only health endpoint (no api/habits/health.mjs, no HABITS_HEALTH_SECRET in api/ or assets/)
//   - .github/workflows/ops-watch.yml (the uptime and digest workflow): both schedules, the digest job's `if:`, and
//     the Supabase health URL with ?apikey=
//   - docs/ops.md documents every alert key, and names error_spike's floor (c_spike_floor) with the migration's value
// Run: node tests/ops/config.test.js
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const exists = (f) => fs.existsSync(path.join(ROOT, f));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

// ===== vercel.json: one functions block =====
console.log("vercel.json functions");
const raw = read("vercel.json");
const count = (raw.match(/"functions"\s*:/g) || []).length;
ok(count === 1, 'the raw vercel.json text has exactly one "functions" key (' + count + ")");
const fns = (JSON.parse(raw).functions) || {};
const limit = (f) => fns[f] && fns[f].maxDuration;
ok(limit("api/habits/dispatch.mjs") === 30, "api/habits/dispatch.mjs maxDuration 30 (" + limit("api/habits/dispatch.mjs") + ")");
for (const f of ["api/health.mjs", "api/monitor/report.mjs", "api/monitor/csp.mjs"]) ok(limit(f) === 10, f + " maxDuration 10 (" + limit(f) + ")");
// The account deletion and photo functions get 15 s once they exist (they arrive with their own areas).
for (const f of ["api/account/delete.mjs", "api/photos/wipe.mjs", "api/photos/sweep.mjs"]) {
  if (exists(f) || fns[f]) ok(limit(f) === 15, f + " maxDuration 15 (" + limit(f) + ")");
}
for (const f of Object.keys(fns)) ok(exists(f), "listed function exists: " + f);
// The whole C14 set, for the files that exist: nothing missing, nothing different.
const C14 = { "api/habits/dispatch.mjs": 30, "api/health.mjs": 10, "api/monitor/report.mjs": 10, "api/monitor/csp.mjs": 10,
  "api/account/delete.mjs": 15, "api/photos/wipe.mjs": 15, "api/photos/sweep.mjs": 15 };
const want = Object.entries(C14).filter(([f]) => exists(f)).map(([f, s]) => f + "=" + s).sort().join(", ");
const have = Object.entries(fns).map(([f, v]) => f + "=" + v.maxDuration).sort().join(", ");
ok(want === have, "the functions block is exactly the C14 set for the files that exist (" + have + ")");
const KNOWN = new Set(["api/habits/dispatch.mjs", "api/health.mjs", "api/monitor/report.mjs", "api/monitor/csp.mjs", "api/account/delete.mjs", "api/photos/wipe.mjs", "api/photos/sweep.mjs"]);
const extra = Object.keys(fns).filter((f) => !KNOWN.has(f));
ok(extra.length === 0, "no function limit outside the agreed list" + (extra.length ? ": " + extra.join(", ") : ""));
ok(Object.values(fns).every((v) => Object.keys(v).every((k) => k === "maxDuration")), "the functions block sets maxDuration only");

// ===== one health endpoint =====
console.log("health endpoint");
ok(exists("api/health.mjs"), "api/health.mjs exists");
ok(!exists("api/habits/health.mjs"), "api/habits/health.mjs does not exist");
let hits = "";
try { hits = execFileSync("git", ["grep", "-n", "HABITS_HEALTH_SECRET", "--", "api", "assets"], { cwd: ROOT, encoding: "utf8" }); }
catch (e) { hits = e.status === 1 ? "" : "git grep failed: " + (e.stderr || e.message); }
ok(hits.trim() === "", "git grep HABITS_HEALTH_SECRET -- api assets is empty" + (hits.trim() ? ": " + hits.trim().split("\n").slice(0, 3).join(" | ") : ""));
ok(/OPS_HEALTH_SECRET/.test(read("api/health.mjs")), "api/health.mjs is protected by OPS_HEALTH_SECRET");

// ===== docs/ops.md covers every alert key and health reason the code can emit =====
console.log("docs/ops.md alert keys and reasons");
{
  const mig = read("supabase/migrations/20261220000100_ops.sql"), hl = read("api/health.mjs"), doc = read("docs/ops.md");
  const fromSql = [...mig.matchAll(/\|\|\s*'([a-z_]+)'::text/g)].map((m) => m[1]);
  const fromJs = [...hl.matchAll(/reasons\.push\("([a-z_]+)"\)/g), ...hl.matchAll(/reasons:\s*\[\s*"([a-z_]+)"\s*\]/g)].map((m) => m[1]);
  const keys = [...new Set([...fromSql, ...fromJs])].sort();
  ok(fromSql.length >= 5 && fromJs.length >= 4, "found the alert keys and reasons in the ops migration and api/health.mjs (" + keys.join(", ") + ")");
  for (const k of keys) ok(doc.includes("`" + k + "`"), "docs/ops.md documents `" + k + "`");
  ok(!/client_errors_spike/.test(doc), "docs/ops.md does not use the old name client_errors_spike");
  // error_spike's floor is one named constant in the migration, and docs/ops.md names it with its current value.
  const floors = [...mig.matchAll(/\bc_spike_floor\s+constant\s+integer\s*:=\s*(\d+)\s*;/g)].map((m) => Number(m[1]));
  ok(floors.length === 1, "the ops migration declares c_spike_floor exactly once (" + floors.join(", ") + ")");
  ok(/v_err_1h\s*>=\s*c_spike_floor\b/.test(mig) && !/v_err_1h\s*>=\s*\d/.test(mig), "error_spike compares against c_spike_floor, not a bare number");
  const floor = floors[0];
  ok(floor > 0 && doc.includes("`c_spike_floor`") && new RegExp("`c_spike_floor`[^\\n]*\\b" + floor + "\\b").test(doc),
    "docs/ops.md names `c_spike_floor` with its current value from the migration (" + floor + ")");
  ok(!/floor of 50|at least 50 (client )?errors|at least 50 in an hour/i.test(doc), "docs/ops.md no longer gives the old floor of 50");
}

// ===== error reports are disclosed: draft privacy page, data inventory, production gate =====
console.log("error report disclosure");
{
  const SENTENCE = "If something breaks, your browser sends us a short technical report: the page path, the error message (with email addresses, long numbers and web addresses stripped out), the script and line, your browser type, and whether you were signed in (yes or no). It never includes your account, your email or anything you typed. We keep these for 30 days.";
  const draft = read("docs/drafts/privacy.html");
  const p = (draft.match(/<p data-inv="error-reports">([\s\S]*?)<\/p>/) || [])[1] || "";
  ok(p.includes(SENTENCE), "docs/drafts/privacy.html has the error-report sentence in a data-inv=\"error-reports\" paragraph");
  ok(!/TONY: add one sentence here when error reporting ships/.test(draft), "the draft's error-report placeholder is gone");
  const { parse } = require("../lib/data-inventory.js");
  const row = parse(path.join(ROOT, "docs/data-inventory.md")).find((r) => r.slug === "error-reports");
  ok(row && /30 days/.test(row.retention) && /ops\.client_errors/.test(row.table_or_place) && /no account id/i.test(row.table_or_place) && row.health === "no",
    "docs/data-inventory.md has an 'Error reports' row: ops.client_errors, no account id, kept 30 days");
  ok(row && draft.toLowerCase().includes(row.privacy_keyword.toLowerCase()), "the row's privacy keyword appears in the draft privacy page");
  ok(/must not reach production until the privacy page with this sentence is signed off/.test(read("docs/ops.md")), "docs/ops.md gates monitor.js on the signed-off privacy page");
}

// ===== ops-watch.yml =====
console.log("ops-watch.yml");
const WATCH = ".github/workflows/ops-watch.yml";
function checkOpsWatch(y) {
  ok(/cron:\s*['"]\*\/15 \* \* \* \*['"]/.test(y), "schedule '*/15 * * * *' (uptime check)");
  ok(/cron:\s*['"]37 14 \* \* \*['"]/.test(y), "schedule '37 14 * * *' (daily digest)");
  ok(/if:[^\n]*github\.event\.schedule\s*==\s*['"]37 14 \* \* \*['"]/.test(y), "the digest job's if: references github.event.schedule == '37 14 * * *'");
  // the Supabase health check line (a supabase.co URL, or a SUPABASE_* variable, followed by /auth/v1/ or /rest/v1/)
  ok(/^[^\n#]*(supabase|\/auth\/v1\/|\/rest\/v1\/)[^\n]*\?apikey=/im.test(y), "the Supabase health URL contains '?apikey='");
}
if (exists(WATCH)) checkOpsWatch(read(WATCH));
// ops-watch.yml is written on its own branch (claude/ops-watch); this check is meant to pass once that branch is merged.
ok(exists(WATCH), WATCH + " exists (enabled after merge)");

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
