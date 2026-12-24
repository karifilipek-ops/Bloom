// The ops-watch workflow (.github/workflows/ops-watch.yml, X4 A6): its shape and its job and step `if:` guards
// (evaluated for each event), plus its probe, incident, Vercel wait, digest fetch and digest scripts run for real, under
// `bash --noprofile --norc -eo pipefail` as GitHub Actions runs them. The probe runs against a local fake site, the
// incident and wait steps against a fake `gh` on PATH (which applies each --jq filter with the real jq), and the
// digest against fixture JSON. Also live-smoke's launch-mode decision. Nothing here reaches the network or GitHub.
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
const NORM_LIVE = "PRODUCTION_LIVE: ${{ vars.OPS_PRODUCTION_LIVE == 'true' && 'true' || '' }}";
const liveRefs = WF.split("\n").filter((l) => l.includes("vars.OPS_PRODUCTION_LIVE"));
ok(liveRefs.length === 3 && liveRefs.every((l) => l.trim() === NORM_LIVE),
  `OPS_PRODUCTION_LIVE is read only as '${NORM_LIVE}' (probe, digest, smoke: ${liveRefs.length} references)`);
ok(!/LIVE_LAUNCHED:/.test(WF) && WF.includes('if [ "$PRODUCTION_LIVE" = true ]; then export LIVE_LAUNCHED=1; fi\n          node tests/live-smoke.browser.js'),
  "the smoke step forces post-launch mode only from the normalised PRODUCTION_LIVE (otherwise live-smoke reads the mode from the site)");
ok(!/HABITS_HEALTH_SECRET|\/api\/habits\/health/.test(WF), "no HABITS_HEALTH_SECRET and no /api/habits/health");
ok(WF.split("node tests/live-smoke.browser.js").length === 2, "runs node tests/live-smoke.browser.js exactly once");
ok(!/deployment_status|github\.event\.deployment/.test(WF), "no deployment_status trigger (Vercel creates no GitHub Deployments)");
ok(/\n  push:\n    branches: \[main\]\n/.test(WF), "on: push to main (the smoke job waits for Vercel's commit status)");
const checkouts = WF.split("\n").map((l, i) => [l, i]).filter(([l]) => /uses: actions\/checkout@/.test(l));
const stepAfter = (i) => { const lines = WF.split("\n"), ind = lines[i].match(/^ */)[0].length, out = []; for (let k = i + 1; k < lines.length && !(lines[k].trim().startsWith("- ") && lines[k].match(/^ */)[0].length <= ind); k++) out.push(lines[k]); return out.join("\n"); };
ok(checkouts.length === 2 && checkouts.every(([, i]) => /\n\s+persist-credentials: false(\n|$)/.test("\n" + stepAfter(i))), `every actions/checkout step sets persist-credentials: false (${checkouts.length} checkouts)`);
const docRefs = WF.match(/docs\/ops\.md[^\n]{0,40}/g) || [];
ok(docRefs.length >= 6 && docRefs.every((r) => /^docs\/ops\.md(?: \(|, )arrives with the members launch\)/.test(r)),
  `every docs/ops.md reference says it arrives with the members launch (${docRefs.length} references)`);
ok(!/npm run test:live/.test(WF) && !/npm run test:live/.test(fs.readFileSync(path.join(ROOT, "tests/live-smoke.browser.js"), "utf8")), "no 'npm run test:live' in the workflow or the live smoke header (it does not exist on main yet)");
ok(/KEY=\$\(grep -oE 'sb_publishable_\[A-Za-z0-9_-\]\+' assets\/js\/auth\.js \| head -1 \|\| true\)/.test(WF), "the key grep cannot end the probe under bash -e (|| true)");

// --- the job and step if: guards, evaluated like GitHub Actions expressions ---
function ghEval(expr, ctx) {
  const toks = expr.match(/'(?:[^']|'')*'|==|!=|&&|\|\||!|\(|\)|[A-Za-z_][\w.-]*/g);
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const num = (v) => v === null || v === undefined ? 0 : typeof v === "boolean" ? +v : typeof v === "string" ? (v.trim() === "" ? 0 : Number(v)) : v;
  const eq = (a, b) => (a === undefined ? null : a) === (b === undefined ? null : b) || (typeof a !== typeof b && num(a) === num(b));
  const truthy = (v) => !(v === null || v === undefined || v === false || v === 0 || v === "" || Number.isNaN(v));
  function primary() {
    const t = next();
    if (t === "(") { const v = or(); next(); return v; }
    if (t === "!") return !truthy(primary());
    if (t[0] === "'") return t.slice(1, -1).replace(/''/g, "'");
    if (t === "true" || t === "false") return t === "true";
    if (t === "null") return null;
    const v = t.split(".").reduce((o, k) => (o == null ? undefined : o[k]), ctx);
    return v === undefined ? null : v;
  }
  function cmp() { let a = primary(); while (peek() === "==" || peek() === "!=") { const op = next(), b = primary(); a = op === "==" ? eq(a, b) : !eq(a, b); } return a; }
  function and() { let a = cmp(); while (peek() === "&&") { next(); const b = cmp(); a = truthy(a) ? b : a; } return a; }
  function or() { let a = and(); while (peek() === "||") { next(); const b = and(); a = truthy(a) ? a : b; } return a; }
  return truthy(or());
}
const jobIf = (job) => (WF.match(new RegExp("\\n  " + job + ":\\n(?:    .*\\n)*?    if: (.*)\\n")) || [])[1];
const EVENTS = {
  "schedule */15": { github: { event_name: "schedule", event: { schedule: "*/15 * * * *" } }, inputs: {} },
  "schedule 14:37": { github: { event_name: "schedule", event: { schedule: "37 14 * * *" } }, inputs: {} },
  "push to main": { github: { event_name: "push", event: {} }, inputs: {} },
  "manual, all false": { github: { event_name: "workflow_dispatch", event: {} }, inputs: { digest: false, simulate: false, smoke: false } },
  "manual digest": { github: { event_name: "workflow_dispatch", event: {} }, inputs: { digest: true, simulate: false, smoke: false } },
  "manual simulate": { github: { event_name: "workflow_dispatch", event: {} }, inputs: { digest: false, simulate: true, smoke: false } },
  "manual smoke": { github: { event_name: "workflow_dispatch", event: {} }, inputs: { digest: false, simulate: false, smoke: true } },
};
const EXPECT = {
  checks: ["schedule */15", "schedule 14:37", "manual, all false", "manual digest", "manual simulate", "manual smoke"],
  digest: ["schedule 14:37", "manual digest"],
  smoke: ["push to main", "manual smoke"],
};
for (const job of Object.keys(EXPECT)) {
  const expr = jobIf(job);
  const runs = expr ? Object.keys(EVENTS).filter((e) => ghEval(expr, EVENTS[e])) : null;
  ok(runs && runs.join("|") === EXPECT[job].join("|"), `job ${job} runs on exactly: ${EXPECT[job].join(", ")} (got: ${runs ? runs.join(", ") : "no if:"})`);
}
const SMOKE_GUARD = "if: github.event_name != 'push' || steps.vercel.outputs.ready == 'true'";
ok(WF.split(SMOKE_GUARD).length - 1 === 5, "checkout, setup-node, npm ci, the Chromium install and the live smoke all carry the Vercel-ready guard");
const sg = SMOKE_GUARD.slice(4), withSteps = (e, steps) => ({ ...EVENTS[e], steps });
ok(ghEval(sg, withSteps("push to main", { vercel: { outputs: { ready: "true" } } })) && !ghEval(sg, withSteps("push to main", { vercel: { outputs: { ready: "false" } } })) &&
  ghEval(sg, withSteps("manual smoke", {})), "the smoke steps run on a push only once Vercel is ready, and always on a manual smoke run");
ok(/- name: Wait for the Vercel production deployment\n        id: vercel\n        if: github\.event_name == 'push'\n/.test(WF), "the Vercel wait is the smoke job's first step and runs only on a push");
const POST_IF = (WF.match(/- name: Post it on the pinned 'Ops digest' issue\n        if: (.*)\n/) || [])[1];
ok(POST_IF === "steps.digest.outputs.has_data == 'true' || inputs.digest", `the digest is posted only with data or on a manual digest run (if: ${POST_IF})`);
const pd = (e, has) => POST_IF && ghEval(POST_IF, withSteps(e, { digest: { outputs: { has_data: has } } }));
ok(POST_IF && pd("schedule 14:37", "true") && !pd("schedule 14:37", "false") && pd("manual digest", "false"), "daily run with no data posts nothing; with data it posts; a manual digest run always posts");

// --- live-smoke decides launch mode from the site unless LIVE_LAUNCHED forces it ---
const { decideLaunch } = require(path.join(ROOT, "tests/live-smoke.browser.js"));
const L = (env, sig) => decideLaunch(env, sig).launched;
ok(L(undefined, { profileStatus: 307, accountsOn: false }) === false, "live-smoke: /profile/ redirecting and accounts off -> pre-launch mode");
ok(L(undefined, { profileStatus: 200, accountsOn: false }) === true && L(undefined, { profileStatus: 307, accountsOn: true }) === true, "live-smoke: /profile/ 200 or BM_ACCOUNTS_ON true -> post-launch mode (the launch deploy's own smoke checks the launched site)");
ok(L(undefined, { profileStatus: 0 }) === false && L("", { profileStatus: 200 }) === true, "live-smoke: an unreachable site is pre-launch (whose checks then fail); an empty LIVE_LAUNCHED means 'read from the site'");
ok(L("1", { profileStatus: 307, accountsOn: false }) === true && L("0", { profileStatus: 200, accountsOn: true }) === false, "live-smoke: LIVE_LAUNCHED=1 / 0 force post- / pre-launch mode");
ok(/\["\/terms\/", "\/consumer-health-data\/", "\/profile\/"\]/.test(fs.readFileSync(path.join(ROOT, "tests/live-smoke.browser.js"), "utf8")), "live-smoke post-launch mode asserts /profile/ answers 200");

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
function bash(script, env, cwd = ROOT) {
  const f = path.join(tmp, "step.sh");
  fs.writeFileSync(f, script);
  // Async on purpose: the fake site lives in this process, so a blocking spawn would starve it.
  // The same shell flags GitHub Actions uses for a run step with no `shell:` (bash -e: a failing command ends the step).
  return new Promise((resolve) => {
    const c = spawn("bash", ["--noprofile", "--norc", "-eo", "pipefail", f], { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, RUNNER_TEMP: tmp, ...env } });
    let stdout = "", stderr = "";
    c.stdout.on("data", (d) => (stdout += d)); c.stderr.on("data", (d) => (stderr += d));
    const t = setTimeout(() => c.kill("SIGKILL"), 60000);
    c.on("close", (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
  });
}
async function probe(env, cwd) {
  reqs.length = 0;
  for (const f of ["out", "summary", "report.md"]) fs.writeFileSync(path.join(tmp, f), "");
  const r = await bash(PROBE, { GITHUB_OUTPUT: path.join(tmp, "out"), GITHUB_STEP_SUMMARY: path.join(tmp, "summary"),
    OPS_HEALTH_SECRET: "", OPS_STAGING_HEALTH_SECRET: "", OPS_STAGING_URL: "", VERCEL_BYPASS_SECRET: "", PRODUCTION_LIVE: "", SIMULATE: "false", ...env }, cwd);
  const out = Object.fromEntries(fs.readFileSync(path.join(tmp, "out"), "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const report = fs.existsSync(path.join(tmp, "report.md")) ? fs.readFileSync(path.join(tmp, "report.md"), "utf8") : "";
  return { code: r.status, out, report, stdout: r.stdout, stderr: r.stderr, reqs: reqs.slice() };
}
const readOut = () => Object.fromEntries(fs.readFileSync(path.join(tmp, "out"), "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const PROBE = runBlock("Probe");
const INCIDENT = runBlock("Open, update or close");
const DIGEST = runBlock("Write the digest");
const FETCH = runBlock("Fetch the health detail");
const VERCEL = runBlock("Wait for the Vercel");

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

    routes = base(health({ ok: true }));
    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE, OPS_STAGING_HEALTH_SECRET: "s3cret" });
    ok(r.out.status === "ok" && /a health secret was sent but no 'environment' came back \(only \{ok\}\): the bearer was not accepted/.test(r.report),
      "a secret sent but only {ok} back: the probe notes the bearer was not accepted (not an incident)");
    r = await probe({ TARGET: "staging", OPS_STAGING_URL: SITE });
    ok(!/no 'environment' came back/.test(r.report) && /no health secret set for staging/.test(r.report), "no secret set: only the 'no health secret' note, not the bearer note");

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

    // assets/js/auth.js without a publishable key: under bash -e the grep must not end the step before it reports.
    const nokey = path.join(tmp, "nokey"); fs.mkdirSync(path.join(nokey, "assets/js"), { recursive: true });
    fs.writeFileSync(path.join(nokey, "assets/js/auth.js"), "// no key here\n");
    r = await probe({ ...prod, PRODUCTION_LIVE: "true" }, nokey);
    ok(r.code === 0 && r.out.status === "fail" && r.out.checks === "supabase" && r.report.includes("FAIL supabase: could not read the project URL and publishable key"),
      `auth.js without a key: the probe finishes and opens the supabase incident (exit ${r.code}, status=${r.out.status}, checks=${r.out.checks})`);

    console.log("- incident steps (fake gh)");
    const bin = path.join(tmp, "bin"); fs.mkdirSync(bin, { recursive: true });
    const ghlog = path.join(tmp, "gh.log");
    // The fake gh logs its arguments and, like gh, applies a --jq filter (with the real jq) to the JSON it answers.
    // `gh api` answers one line of $FAKE_API per call (the last line repeats); a line FAIL makes that call fail.
    fs.writeFileSync(path.join(bin, "gh"), [
      "#!/bin/bash",
      'echo "gh $*" >> "$GHLOG"',
      'jqf=""; prev=""; for a in "$@"; do [ "$prev" = --jq ] && jqf="$a"; prev="$a"; done',
      'emit() { if [ -n "$jqf" ]; then printf \'%s\' "$1" | jq -r "$jqf"; else printf \'%s\\n\' "$1"; fi; }',
      'case "$1 $2" in',
      '  "issue list") printf \'%s\' "$FAKE_NUM";;',
      '  "issue view") emit "$FAKE_VIEW";;',
      '  "issue create") echo "https://github.com/o/r/issues/77";;',
      "esac",
      'if [ "$1" = api ]; then',
      '  line=$(head -1 "$FAKE_API"); if [ "$(wc -l < "$FAKE_API")" -gt 1 ]; then sed -i 1d "$FAKE_API"; fi',
      '  if [ "$line" = FAIL ] || [ -z "$line" ]; then exit 1; fi',
      '  emit "$line"',
      "fi", ""].join("\n"), { mode: 0o755 });
    const view = (body, comments = []) => JSON.stringify({ body, comments: comments.map(([login, b]) => ({ author: { login }, body: b })) });
    fs.writeFileSync(path.join(tmp, "report.md"), "- FAIL health: HTTP 503\n");
    const gh = async (env) => {
      fs.writeFileSync(ghlog, "");
      const res = await bash(INCIDENT, { PATH: bin + ":" + process.env.PATH, GHLOG: ghlog, TARGET: "staging", ALERT_CC: "trainbloom", RUN_URL: "https://run/1", FAKE_NUM: "", FAKE_VIEW: view(""), CHECKS: "", ...env });
      return { code: res.status, calls: fs.readFileSync(ghlog, "utf8").split("\n").filter((l) => l && !l.includes("label create")) };
    };
    let g = await gh({ STATUS: "fail", CHECKS: "health" });
    ok(g.code === 0 && g.calls.some((c) => c.startsWith("gh issue create --title Bodymath staging incident: health --label incident --label staging")), "a failure with no open issue creates one labelled incident + staging");
    {
      const body = fs.readFileSync(path.join(tmp, "body.md"), "utf8").split("\n");
      ok(body[0] === "<!-- ops-watch checks: health -->" && body[1] === "cc @trainbloom", `the incident body keeps the marker first and cc-mentions @trainbloom, the owner's own handle (a mention emails whatever the Watch settings are): ${JSON.stringify(body.slice(0, 2))}`);
    }
    g = await gh({ STATUS: "fail", CHECKS: "health", FAKE_NUM: "5", FAKE_VIEW: view("<!-- ops-watch checks: health -->") });
    ok(g.code === 0 && !g.calls.some((c) => /issue (comment|create)/.test(c)), "the same failing checks on an open issue: no new comment (no email every 15 minutes)");
    g = await gh({ STATUS: "fail", CHECKS: "health", FAKE_NUM: "5", FAKE_VIEW: view("<!-- ops-watch checks: home -->", [["github-actions", "<!-- ops-watch checks: health -->\nrun"]]) });
    ok(!g.calls.some((c) => /issue (comment|create)/.test(c)), "the latest marker in a github-actions comment counts (unchanged checks: no comment)");
    g = await gh({ STATUS: "fail", CHECKS: "health,home", FAKE_NUM: "5", FAKE_VIEW: view("<!-- ops-watch checks: health -->") });
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body-file")), "a changed set of failing checks comments on the open issue");
    g = await gh({ STATUS: "fail", CHECKS: "health,home", FAKE_NUM: "5", FAKE_VIEW: view("<!-- ops-watch checks: health -->", [["a-visitor", "<!-- ops-watch checks: health,home -->"]]) });
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body-file")), "a visitor's comment with a forged marker is ignored (the changed checks are still reported)");
    g = await gh({ STATUS: "ok", FAKE_NUM: "5" });
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body recovered")) && g.calls.includes("gh issue close 5"), "all checks passing: 'recovered' comment, then the issue is closed");
    ok(g.calls.some((c) => c.startsWith("gh issue comment 5 --body recovered") && c.endsWith("(cc @trainbloom)")), "the 'recovered' comment cc-mentions @trainbloom");
    ok(/--title "Bodymath production incident: live smoke"[^\n]*--body "cc @\$ALERT_CC /.test(WF) && /recovered: the live smoke suite passed in \$RUN_URL \(cc @\$ALERT_CC\)/.test(WF) && (WF.match(/^\s+ALERT_CC: trainbloom\b/gm) || []).length === 2,
      "the incident steps set ALERT_CC to trainbloom, and the live smoke incident and its 'recovered' comment cc-mention it too");
    g = await gh({ STATUS: "ok" });
    ok(!g.calls.some((c) => /issue (comment|create|close)/.test(c)), "all checks passing with no open issue: nothing posted");

    console.log("- smoke: wait for Vercel (fake gh api)");
    const apiFile = path.join(tmp, "api.txt");
    const st = (...pairs) => JSON.stringify({ state: "pending", statuses: pairs.map(([context, state]) => ({ context, state })) });
    const wait = async (lines, env = {}) => {
      fs.writeFileSync(apiFile, lines.join("\n") + "\n"); fs.writeFileSync(ghlog, "");
      for (const f of ["out", "summary"]) fs.writeFileSync(path.join(tmp, f), "");
      const res = await bash(VERCEL, { PATH: bin + ":" + process.env.PATH, GHLOG: ghlog, FAKE_API: apiFile, GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc123",
        GITHUB_OUTPUT: path.join(tmp, "out"), GITHUB_STEP_SUMMARY: path.join(tmp, "summary"), OPS_WATCH_POLL_INTERVAL_S: "0", ...env });
      return { code: res.status, out: readOut(), summary: fs.readFileSync(path.join(tmp, "summary"), "utf8"), calls: fs.readFileSync(ghlog, "utf8").split("\n").filter(Boolean) };
    };
    let w = await wait([st(["Vercel", "pending"]), "FAIL", st(), st(["Vercel Preview Comments", "success"], ["Vercel", "pending"]), st(["Vercel", "success"])]);
    ok(w.code === 0 && w.out.ready === "true" && w.calls.length === 5, `pending, an API error, no status yet and another context's success keep polling; 'Vercel' success -> ready=true (${w.calls.length} polls)`);
    ok(w.calls.every((c) => c.startsWith("gh api repos/o/r/commits/abc123/status --jq")), "it polls repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/status");
    ok(/\bsleep "\$interval"/.test(VERCEL) && /OPS_WATCH_POLL_INTERVAL_S:-20\}/.test(VERCEL) && /OPS_WATCH_POLL_MAX_S:-900\}/.test(VERCEL), "it polls every 20 s for at most 15 minutes by default");
    for (const bad of ["failure", "error"]) {
      w = await wait([st(["Vercel", bad])]);
      ok(w.code === 0 && w.out.ready === "false" && w.summary.includes(`Live smoke skipped: the Vercel deployment of abc123 reported '${bad}' (no incident)`), `Vercel '${bad}': the step ends neutral (exit 0, ready=false) with a note in the run summary`);
    }
    w = await wait([st(["Vercel", "pending"])], { OPS_WATCH_POLL_MAX_S: "0" });
    ok(w.code === 0 && w.out.ready === "false" && /not ready within the wait \(last status: pending\)/.test(w.summary), "never ready within the wait: neutral, ready=false, a note in the run summary");

    console.log("- digest");
    // staging.json is a REAL /api/health detail (tests/ops/fixtures/ops-health.json, written and shape-checked by
    // tests/ops/api.test.mjs against public.ops_health()), with one '@' string added to prove it is dropped.
    const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "ops-health.json"), "utf8"));
    const live = JSON.parse(JSON.stringify(FIX));
    live.top_errors = [...live.top_errors, { count: 1, kind: "error", message: "mail me@x.com", path: "/" }];
    live.habits = { ...(live.habits || {}), mode: "testers", push_enabled: true };
    fs.writeFileSync(path.join(tmp, "production.json"), '{"_note":"no health secret set"}');
    fs.writeFileSync(path.join(tmp, "staging.json"), JSON.stringify(live));
    const digest = async (prod, stag) => {
      fs.writeFileSync(path.join(tmp, "production.json"), prod); fs.writeFileSync(path.join(tmp, "staging.json"), stag);
      for (const f of ["out", "summary", "digest.md"]) fs.writeFileSync(path.join(tmp, f), "");
      const res = await bash(DIGEST, { GITHUB_STEP_SUMMARY: path.join(tmp, "summary"), GITHUB_OUTPUT: path.join(tmp, "out"), RUN_URL: "https://run/2", PRODUCTION_LIVE: "" });
      return { status: res.status, md: fs.readFileSync(path.join(tmp, "digest.md"), "utf8"), out: readOut() };
    };
    const d = await digest('{"_note":"no health secret set"}', JSON.stringify(live));
    const md = d.md;
    ok(d.out.has_data === "true", "health detail from one target: has_data=true (the daily run posts it)");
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
    ok(cspKey && md.includes("`" + cspKey + "` " + FIX.csp_by_directive[cspKey]), "CSP reports by directive and origin appear, each key in a code span");
    ok(md.includes(`storage_pct: ${FIX.storage_pct}`), "storage % appears");
    ok(/Habits: .*mode testers/.test(md), "the Habits section appears");
    ok(!md.includes("@"), "no string containing '@' reaches the digest");
    ok(/pre-launch: expected/.test(md), "production without a secret before launch is noted, not treated as an error");

    // Visitor-controlled strings (error message and path, CSP directive keys) render inert: one code span per cell,
    // no pipe or backtick to break out of it, no line break to start a new Markdown line.
    const evil = JSON.parse(JSON.stringify(FIX));
    evil.top_errors = [{ count: 1, kind: "error", message: "a|b `c` <img src=x> [click](https://evil.example/x)\r\n## injected\n| 9 | x |", path: "/p|`q`\n<b>" }];
    evil.csp_by_directive = { "script-src `x`|y\n# h <img src=x>": 3 };
    const e1 = await digest('{"_note":"no health secret set"}', JSON.stringify(evil));
    const rows = e1.md.split("\n").filter((l) => l.includes("img src=x") && l.startsWith("|"));
    ok(rows.length === 1 && /^\| 1 \| error \| `[^`|\n]*` \| `[^`|\n]*` \|$/.test(rows[0]) && rows[0].includes("<img src=x>") && rows[0].includes("[click](https://evil.example/x)"),
      "a hostile error message and path stay inside one code span each, in one table row" + (rows.length ? ` (${rows[0]})` : ""));
    ok(!e1.md.split("\n").some((l) => /^(## injected|\| 9 \| x \||<b>|# h)/.test(l)), "no newline in a message, path or CSP key starts a new Markdown line");
    ok(/CSP reports by directive and origin \(last 24 h\): `script-src 'x''y # h <img src=x>` 3$/m.test(e1.md), "a hostile CSP directive key renders inside one code span");
    const e2 = await digest('{"_note":"no health secret set"}', JSON.stringify({ ...FIX, csp_by_directive: { ["k".repeat(400)]: 1 } }));
    const cspLine = (e2.md.match(/CSP reports by directive[^\n]*/) || [""])[0];
    ok(e2.status === 0 && (cspLine.match(/`(k+)`/) || [, ""])[1].length <= 200, "a code span is capped at 200 characters");

    // Only {ok}: the bearer was not accepted. No alerts, CSP or errors lines for that target, and no data to post.
    const e3 = await digest('{"_note":"no health secret set"}', '{"ok":true}');
    const stagingPart = e3.md.split("### staging")[1] || "";
    ok(stagingPart.includes("only {ok} returned: the bearer was not accepted (or the health secret is not set)") && !/open alerts|CSP reports|Top errors/.test(stagingPart),
      "only {ok} back: the digest says the bearer was not accepted and skips the alerts, CSP and errors lines");
    ok(e3.out.has_data === "false" && e3.md.includes("No target returned health detail beyond {ok}"), "no target with detail: has_data=false, and the (manual) digest says why");
    const e4 = await digest('{"_note":"request failed"}', "not json");
    ok(e4.status === 0 && e4.out.has_data === "false", "notes and non-JSON only: has_data=false");

    console.log("- digest fetch");
    for (const f of ["production.json", "staging.json", "curl.err"]) fs.rmSync(path.join(tmp, f), { force: true });
    const fr = await bash(FETCH, { OPS_HEALTH_SECRET: "", OPS_STAGING_HEALTH_SECRET: "s", OPS_STAGING_URL: "http://ops-leak-check.invalid", VERCEL_BYPASS_SECRET: "" });
    const errLog = fs.existsSync(path.join(tmp, "curl.err")) ? fs.readFileSync(path.join(tmp, "curl.err"), "utf8") : "";
    ok(fr.status === 0 && /request failed/.test(fs.readFileSync(path.join(tmp, "staging.json"), "utf8")), "a failing curl: the fetch step finishes and notes 'request failed'");
    ok(errLog.includes("ops-leak-check.invalid") && !(fr.stdout + fr.stderr).includes("ops-leak-check"), "curl's error (which names the host) goes to $RUNNER_TEMP/curl.err, not to the public log");
  } catch (e) {
    ok(false, "unexpected error: " + (e && e.stack || e));
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
