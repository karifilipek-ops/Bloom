// The ops-watch workflow (.github/workflows/ops-watch.yml, X4 A6): its shape, plus its probe, incident and digest
// scripts run for real. The probe runs against a local fake site, the incident steps against a fake `gh` on PATH, and
// the digest against fixture JSON. Nothing here reaches the network or GitHub.
// Needs bash, curl and jq (present on the CI runners). Run: node tests/ops/watch.test.js
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), http = require("http");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const WF = fs.readFileSync(path.join(ROOT, ".github/workflows/ops-watch.yml"), "utf8");
const AUTH_KEY = (fs.readFileSync(path.join(ROOT, "assets/js/auth.js"), "utf8").match(/sb_publishable_[A-Za-z0-9_-]+/) || [])[0];
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };

// The `run: |` block of the step whose name starts with `stepName`, dedented.
function runBlock(stepName) {
  const lines = WF.split("\n");
  const i = lines.findIndex((l) => l.trim().startsWith("- name: " + stepName));
  if (i < 0) throw new Error("no step " + stepName);
  let j = i + 1;
  while (j < lines.length && !/^\s*run: \|\s*$/.test(lines[j])) j++;
  const body = [], indent = lines[j + 1].match(/^ */)[0].length;
  for (let k = j + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.trim() && l.match(/^ */)[0].length < indent) break;
    body.push(l.slice(indent));
  }
  return body.join("\n") + "\n";
}

console.log("- shape");
ok(/^permissions:\n  contents: read\n  issues: write\n/m.test(WF), "permissions are exactly contents: read and issues: write");
ok(!/contents:\s*write/.test(WF), "no contents: write");
ok(WF.includes("- cron: '*/15 * * * *'") && WF.includes("- cron: '37 14 * * *'"), "both schedules: */15 and the daily 14:37 UTC digest");
ok(/digest:\n\s+if: github\.event\.schedule == '37 14 \* \* \*' \|\| inputs\.digest\n/.test(WF), "the digest job runs only on the 14:37 schedule or inputs.digest");
["digest", "simulate", "smoke"].forEach((k) => ok(new RegExp(`\\n      ${k}:\\n(?:        .*\\n)*?        type: boolean`).test(WF), `workflow_dispatch input ${k} is a boolean`));
ok(/target: \[production, staging\]/.test(WF), "checks run for the targets production and staging");
ok(WF.includes("/auth/v1/health?apikey=$KEY"), "the Supabase health URL carries ?apikey=");
ok(!/sb_publishable_[A-Za-z0-9]/.test(WF) && WF.includes("assets/js/auth.js"), "the publishable key is read from assets/js/auth.js at run time, not written into the workflow");
["OPS_HEALTH_SECRET", "OPS_STAGING_HEALTH_SECRET", "OPS_STAGING_URL", "VERCEL_BYPASS_SECRET"].forEach((s) => ok(WF.includes("secrets." + s), "reads secrets." + s));
ok(WF.includes("vars.OPS_PRODUCTION_LIVE"), "the pre-launch rule reads the repository variable OPS_PRODUCTION_LIVE");
ok(!/HABITS_HEALTH_SECRET|\/api\/habits\/health/.test(WF), "no HABITS_HEALTH_SECRET and no /api/habits/health");
ok(WF.split("node tests/live-smoke.browser.js").length === 2, "runs node tests/live-smoke.browser.js exactly once");
ok(/github\.event\.deployment\.environment == 'Production'/.test(WF) && /inputs\.smoke/.test(WF), "the smoke job runs on a Production deployment or inputs.smoke");

// --- a fake site: answers by path, records every request ---
const reqs = [];
let routes = {};
const server = http.createServer((q, s) => {
  reqs.push({ url: q.url, headers: q.headers });
  const p = q.url.split("?")[0];
  const r = routes[q.url] || routes[p];
  if (!r) { s.writeHead(404); return s.end("not found"); }
  s.writeHead(r[0], { "content-type": r[2] || "text/html" }); s.end(r[1]);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ops-watch-"));
function bash(script, env) {
  const f = path.join(tmp, "step.sh");
  fs.writeFileSync(f, script);
  // Async on purpose: the fake site lives in this process, so a blocking spawn would starve it.
  return new Promise((resolve) => {
    const c = spawn("bash", [f], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, RUNNER_TEMP: tmp, ...env } });
    let stdout = "", stderr = "";
    c.stdout.on("data", (d) => (stdout += d)); c.stderr.on("data", (d) => (stderr += d));
    const t = setTimeout(() => c.kill("SIGKILL"), 60000);
    c.on("close", (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
  });
}
async function probe(env) {
  reqs.length = 0;
  for (const f of ["out", "summary"]) fs.writeFileSync(path.join(tmp, f), "");
  const r = await bash(PROBE, { GITHUB_OUTPUT: path.join(tmp, "out"), GITHUB_STEP_SUMMARY: path.join(tmp, "summary"),
    OPS_HEALTH_SECRET: "", OPS_STAGING_HEALTH_SECRET: "", OPS_STAGING_URL: "", VERCEL_BYPASS_SECRET: "", PRODUCTION_LIVE: "", SIMULATE: "false", ...env });
  const out = Object.fromEntries(fs.readFileSync(path.join(tmp, "out"), "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const report = fs.existsSync(path.join(tmp, "report.md")) ? fs.readFileSync(path.join(tmp, "report.md"), "utf8") : "";
  return { code: r.status, out, report, stderr: r.stderr, reqs: reqs.slice() };
}
const PROBE = runBlock("Probe");
const INCIDENT = runBlock("Open, update or close");
const DIGEST = runBlock("Write the digest");

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const SITE = `http://127.0.0.1:${server.address().port}`;
  const health = (o, code = 200) => [code, JSON.stringify(o), "application/json"];
  const base = (h) => ({
    "/": [200, "<title>Bodymath</title>"], "/protein-calculator-1/": [200, "calc"], "/api/health": h,
    "/api/habits/env": [200, `window.BM_HABITS_ENV = {"enabled":true,"supabaseUrl":"${SITE}","supabaseKey":"sb_publishable_stagingkey"};\n`, "application/javascript"],
    "/auth/v1/health": [200, "{}", "application/json"],
  });
  try {
    console.log("- probe: staging");
    routes = base(health({ ok: true, environment: "staging", reasons: [] }));
    let r = await probe({ TARGET: "staging" });
    ok(r.code === 0 && r.out.status === "skip" && r.reqs.length === 0, `OPS_STAGING_URL unset: skipped cleanly, no requests, no incident (status=${r.out.status})`);

    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE + "/", OPS_STAGING_HEALTH_SECRET: "s3cret", VERCEL_BYPASS_SECRET: "byp" });
    ok(r.out.status === "ok", `all checks pass: status=ok (${r.out.status}; ${r.report.trim().replace(/\n/g, " | ")})`);
    const hreq = r.reqs.find((q) => q.url.startsWith("/api/health"));
    ok(hreq && hreq.headers.authorization === "Bearer s3cret", "the health call sends the staging bearer");
    const siteReqs = r.reqs.filter((q) => !q.url.startsWith("/auth/"));
    ok(siteReqs.length === 4 && siteReqs.every((q) => q.headers["x-vercel-protection-bypass"] === "byp"), `every request to the staging host sends x-vercel-protection-bypass (${siteReqs.length} requests)`);
    ok(r.reqs.some((q) => q.url === "/auth/v1/health?apikey=sb_publishable_stagingkey"), "staging Supabase health uses the URL and key from the staging /api/habits/env");

    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE, OPS_STAGING_HEALTH_SECRET: "s3cret" });
    ok(r.reqs.every((q) => !("x-vercel-protection-bypass" in q.headers)), "no bypass header when VERCEL_BYPASS_SECRET is unset");

    routes = base(health({ ok: false, environment: "staging", reasons: ["dispatch_stale"] }, 503));
    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE, OPS_STAGING_HEALTH_SECRET: "s3cret" });
    ok(r.out.status === "fail" && r.out.checks === "health" && /dispatch_stale/.test(r.report), `health 503 with a reason: fail, checks=health, reason in the report (${r.out.checks})`);

    routes = base(health({ ok: true, environment: "production", reasons: [] }));
    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE, OPS_STAGING_HEALTH_SECRET: "s3cret" });
    ok(r.out.status === "fail" && /environment is 'production', expected 'staging'/.test(r.report), "a staging host answering as production is a failure");

    routes = { ...base(health({ ok: true })), "/": [200, "<title>Something else</title>"] };
    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE });
    ok(r.out.status === "fail" && r.out.checks === "home", `home without 'bodymath' fails the home check (${r.out.checks})`);

    console.log("- probe: production");
    const prod = { TARGET: "production", OPS_WATCH_PRODUCTION_BASE: SITE, OPS_WATCH_PRODUCTION_SUPABASE: SITE, OPS_HEALTH_SECRET: "p" };
    const noHealth = base([404, "not found"]);
    routes = noHealth;
    r = await probe(prod);
    ok(r.out.status === "ok" && /pre-launch/.test(r.report), `pre-launch (OPS_PRODUCTION_LIVE unset): a missing /api/health is not an incident (status=${r.out.status})`);
    ok(AUTH_KEY && r.reqs.some((q) => q.url === "/auth/v1/health?apikey=" + AUTH_KEY), "production Supabase health sends ?apikey= with the key from assets/js/auth.js");
    r = await probe({ ...prod, PRODUCTION_LIVE: "true" });
    ok(r.out.status === "fail" && r.out.checks === "health", `OPS_PRODUCTION_LIVE=true: the same failure is an incident (${r.out.checks})`);
    r = await probe({ ...prod, SIMULATE: "true" });
    ok(r.reqs.some((q) => q.url === "/api/health?simulate=fail"), "simulate=true calls /api/health?simulate=fail");
    ok(r.out.status === "fail" && r.out.checks === "health", "simulate=true opens an incident even before launch");
    routes = base(health({ ok: true, environment: "production", reasons: [] }));
    r = await probe({ ...prod, PRODUCTION_LIVE: "true" });
    ok(r.out.status === "ok", "simulate=false afterwards: all checks pass (recovery)");

    console.log("- incident steps (fake gh)");
    const bin = path.join(tmp, "bin"); fs.mkdirSync(bin, { recursive: true });
    const ghlog = path.join(tmp, "gh.log");
    fs.writeFileSync(path.join(bin, "gh"), `#!/bin/bash\necho "gh $*" >> "$GHLOG"\ncase "$1 $2" in\n  "issue list") printf '%s' "$FAKE_NUM";;\n  "issue view") printf '%s' "$FAKE_LAST";;\n  "issue create") echo "https://github.com/o/r/issues/77";;\nesac\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(tmp, "report.md"), "- FAIL health: HTTP 503\n");
    const gh = async (env) => {
      fs.writeFileSync(ghlog, "");
      const res = await bash(INCIDENT, { PATH: bin + ":" + process.env.PATH, GHLOG: ghlog, TARGET: "staging", RUN_URL: "https://run/1", FAKE_NUM: "", FAKE_LAST: "", CHECKS: "", ...env });
      return { code: res.status, calls: fs.readFileSync(ghlog, "utf8").split("\n").filter((l) => l && !l.includes("label create")) };
    };
    let g = await gh({ STATUS: "fail", CHECKS: "health" });
    ok(g.code === 0 && g.calls.some((c) => c.startsWith("gh issue create --title Bodymath staging incident: health --label incident --label staging")), "a failure with no open issue creates one labelled incident + staging");
    g = await gh({ STATUS: "fail", CHECKS: "health", FAKE_NUM: "5", FAKE_LAST: "<!-- ops-watch checks: health -->" });
    ok(!g.calls.some((c) => /issue (comment|create)/.test(c)), "the same failing checks on an open issue: no new comment (no email every 15 minutes)");
    g = await gh({ STATUS: "fail", CHECKS: "health,home", FAKE_NUM: "5", FAKE_LAST: "<!-- ops-watch checks: health -->" });
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body-file")), "a changed set of failing checks comments on the open issue");
    g = await gh({ STATUS: "ok", FAKE_NUM: "5" });
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body recovered")) && g.calls.includes("gh issue close 5"), "all checks passing: 'recovered' comment, then the issue is closed");
    g = await gh({ STATUS: "ok" });
    ok(!g.calls.some((c) => /issue (comment|create|close)/.test(c)), "all checks passing with no open issue: nothing posted");

    console.log("- digest");
    // staging.json is a REAL /api/health detail (tests/ops/fixtures/ops-health.json, written and shape-checked by
    // tests/ops/api.test.mjs against public.ops_health()), with one '@' string added to prove it is dropped.
    const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "ops-health.json"), "utf8"));
    const live = JSON.parse(JSON.stringify(FIX));
    live.top_errors = [...live.top_errors, { count: 1, kind: "error", message: "mail me@x.com", path: "/" }];
    live.habits = { ...(live.habits || {}), mode: "testers", push_enabled: true };
    fs.writeFileSync(path.join(tmp, "production.json"), '{"_note":"no health secret set"}');
    fs.writeFileSync(path.join(tmp, "staging.json"), JSON.stringify(live));
    const d = await bash(DIGEST, { GITHUB_STEP_SUMMARY: path.join(tmp, "summary"), RUN_URL: "https://run/2", PRODUCTION_LIVE: "" });
    const md = fs.existsSync(path.join(tmp, "digest.md")) ? fs.readFileSync(path.join(tmp, "digest.md"), "utf8") : "";
    ok(d.status === 0 && /### staging/.test(md) && md.includes(`client_errors_1h: ${FIX.client_errors_1h}`), "the digest renders the staging health numbers");
    // Every field the digest reads must be one the real response has (no drift between the digest and ops_health()).
    const known = JSON.parse((DIGEST.match(/const KNOWN = (\[[^\]]*\])/) || [, "[]"])[1].replace(/\s+/g, " "));
    const skip = JSON.parse("[" + ((DIGEST.match(/const SKIP = new Set\(\[([^\]]*)\]\)/) || [, ""])[1]) + "]");
    const reads = [...new Set([...DIGEST.matchAll(/\bd\.([a-z_]+)/g)].map((m) => m[1]))].filter((k) => k !== "_note");
    const missing = [...known, ...skip, ...reads].filter((k) => !(k in FIX));
    ok(known.length > 5 && reads.length > 3 && missing.length === 0, "every field the digest reads is in the real ops_health() response" + (missing.length ? " (missing: " + missing.join(", ") + ")" : ""));
    const unread = Object.keys(FIX).filter((k) => !known.includes(k) && !skip.includes(k));
    const lost = unread.filter((k) => (FIX[k] !== null && typeof FIX[k] === "object") || !md.includes(`- ${k}: `));
    ok(lost.length === 0, "every key of the real response is listed, deliberately skipped, or printed as a plain number" + (lost.length ? " (lost: " + lost.join(", ") + ")" : ""));
    ok(FIX.top_errors.length && md.includes(FIX.top_errors[0].message) && md.includes(`| ${FIX.top_errors[0].count} | ${FIX.top_errors[0].kind} |`), "top errors appear (count, kind, message, path)");
    ok(FIX.open_alerts.length && md.includes("open alerts: " + FIX.open_alerts.map((a) => a.key).join(", ")), "open alerts come from open_alerts");
    const cspKey = Object.keys(FIX.csp_by_directive)[0];
    ok(cspKey && md.includes(`${cspKey} ${FIX.csp_by_directive[cspKey]}`), "CSP reports by directive and origin appear");
    ok(md.includes(`storage_pct: ${FIX.storage_pct}`), "storage % appears");
    ok(/Habits: .*mode testers/.test(md), "the Habits section appears");
    ok(!md.includes("@"), "no string containing '@' reaches the digest");
    ok(/pre-launch: expected/.test(md), "production without a secret before launch is noted, not treated as an error");
  } catch (e) {
    ok(false, "unexpected error: " + (e && e.stack || e));
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
