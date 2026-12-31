// Runs the Playwright browser suites, one shard at a time, against this repo served on localhost.
//   node tests/run-browser.js <shard>     one of the shards below
//   node tests/run-browser.js all         every shard, in order
//   node tests/run-browser.js --list      prints the shard table as JSON (tests/ci/list-tests.js reads it)
//   node tests/run-browser.js --files a,b only these registered suites, in shard order (package.json "test:photos")
// Env: PORT (default 8765) is where the repo is served; each suite gets BASE=http://localhost:$PORT.
//      BROWSER_JOBS (default 1) runs that many suites of a shard at a time, each worker with its own server on
//      PORT, PORT+10, PORT+20, ... (a suite may start its own servers just above its PORT: photos-csp uses PORT+1);
//      the SERIAL suites still run alone, after the others (see SERIAL). CI sets it in ci.yml.
//
// Before running, it checks that every tests/**/*.browser.js file and tests/habits/browser.test.js is in exactly one
// shard (NOT_SHARDED lists the exceptions), and that every registered file exists (a suite on the expected-fail list may not exist yet). Any problem
// exits 1 and names the file. If node_modules/playwright, axe-core or posthog-js is missing it runs
// `npm ci --no-audit --no-fund` first; it never installs browsers.
//
// Each suite's output is streamed (with BROWSER_JOBS above 1, held and printed whole when the suite ends) and written
// to test-output/<suite>.log. A suite counts as failed when it exits
// non-zero, prints a line starting with FAIL, reports a non-zero "failed" count, or reports 0 passes. A suite on the
// expected-fail list that fails is shown as XFAIL and does not fail the run; one that passes is shown as XPASS and
// fails the run, so it gets taken off the list. Only the 'launch' shard may be empty.
"use strict";
const fs = require("fs"), path = require("path"), net = require("net"), http = require("http");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
// The longest shard sets how long every launch waits, so they are balanced on the times in SECS: each takes about 9 minutes
// or less with BROWSER_JOBS=2. members.browser.js and weight.browser.js take 8 to 9 minutes alone, so nothing gets faster
// than that without splitting them. A new shard also goes in the matrix of ci.yml and members-nightly.yml.
const SHARDS = {
  // Member pages. members.browser.js (sections 1-14) and members-2 (15-19 and the live XP toasts) run side by side.
  members: ["tests/members.browser.js", "tests/members-2.browser.js", "tests/members-access.browser.js",
    "tests/members-header.browser.js", "tests/weight-perf.browser.js"],
  // The Trending Weight Tracker's long suite, with sign-in beside it.
  weight: ["tests/weight.browser.js", "tests/signin.browser.js", "tests/weight-prefill.browser.js",
    "tests/room-first-visit.browser.js", "tests/members-icons.browser.js", "tests/members-start.browser.js",
    "tests/members-replace.browser.js"],
  // Saving, and moving between member tabs.
  flows: ["tests/members-saves.browser.js", "tests/a11y-members.browser.js", "tests/save-consistency.browser.js",
    "tests/fiber-save.browser.js", "tests/members-tabs.browser.js"],
  // The calculators, and progress photos' body outline.
  tools: ["tests/body.browser.js", "tests/muscle-map.browser.js", "tests/answers.browser.js", "tests/orm-result.browser.js",
    "tests/steppers.browser.js", "tests/calc-motion.browser.js", "tests/dial.browser.js", "tests/photos-loaders.browser.js",
    "tests/photos-upload.browser.js", "tests/photos-usage.browser.js", "tests/photos-reports.browser.js",
    "tests/photos-focus.browser.js"],
  // Getting around the site.
  site: ["tests/site-trips.browser.js", "tests/page-trips.browser.js", "tests/home-header.browser.js",
    "tests/account-button.browser.js", "tests/accounts-switch.browser.js", "tests/staging-site.browser.js",
    "tests/photos-csp.browser.js", "tests/photos-sync.browser.js", "tests/consent.browser.js"],
  // Progress photos.
  photos: ["tests/photos-a11y.browser.js", "tests/photos-account-delete.browser.js", "tests/photos-export.browser.js",
    "tests/photos-viewer.browser.js", "tests/photos-camera.browser.js", "tests/photos-measure.browser.js",
    "tests/photos-scale.browser.js", "tests/photos-delete.browser.js"],
  habits: ["tests/habits/browser.test.js", "tests/habits/paging.browser.js", "tests/habits/member.browser.js",
    "tests/habits/a11y.browser.js"],
  // Every public page: links, weight, privacy.
  pages: ["tests/page-weight.browser.js", "tests/legal-links.browser.js", "tests/supplement-index.browser.js",
    "tests/monitor.browser.js", "tests/analytics-scope.browser.js", "tests/photos-access.browser.js",
    "tests/photos-consent.browser.js"],
  // Where Do You Rank runs alone (SERIAL), so little else is here.
  launch: ["tests/where-do-you-rank.browser.js", "tests/production-mode.browser.js", "tests/fonts.browser.js",
    "tests/privacy.browser.js", "tests/no-network.browser.js", "tests/weight-ruler.browser.js"],
};
// Suites known to fail until the named fix lands: suite -> id of the fix that turns it green.
const EXPECTED_FAIL = {
};
const MAY_BE_EMPTY = new Set(["launch"]);
// Browser suites deliberately in no shard: the live smoke test talks to the real site (package.json "test:live").
const NOT_SHARDED = new Set(["tests/live-smoke.browser.js"]);

// With BROWSER_JOBS above 1, these suites run alone, once the rest of their shard has finished, because they assert
// timings that another suite running beside them could stretch:
const SERIAL = new Set([
  "tests/page-weight.browser.js",   // the first frame's stylesheets and fonts, and byte budgets per page
  "tests/site-trips.browser.js",    // bm-a-in arrives within IN_MS (300 ms) of the page starting
  "tests/photos-scale.browser.js",  // a scrub step paints in under 50 ms (median) at 4x CPU throttling
  "tests/photos-delete.browser.js", // the 'Deleted.' toast comes in under 900 ms
  "tests/weight-perf.browser.js",   // the logbook's first row under 1,000 ms at 4x CPU throttling
  "tests/members-tabs.browser.js",  // tap to the next tab's header under 1,300 ms (median) at 4x CPU throttling
  "tests/where-do-you-rank.browser.js",   // drags and rolls the number frame by frame and compares pictures to the pixel
]);
// Seconds each suite took in CI (the longest of three runs, 30 Dec 2026), to balance the shards by hand and to start the longest first when
// BROWSER_JOBS is above 1. A suite not listed counts as SECS_DEFAULT. Nothing fails when these are out of date.
const SECS = {
  members: 527, "members-2": 354, "members-access": 109, "members-header": 46, "weight-perf": 12, weight: 524, signin: 315, "weight-prefill": 107,
  "room-first-visit": 42, "members-icons": 14, "members-start": 10, "members-replace": 10, "members-saves": 297, "a11y-members": 241,
  "save-consistency": 116, "fiber-save": 10, "members-tabs": 131, body: 356, "muscle-map": 47, answers: 176, "orm-result": 128, steppers: 9,
  "calc-motion": 10, dial: 32, "photos-loaders": 20, "photos-upload": 19, "photos-usage": 18, "photos-reports": 18, "photos-focus": 7,
  "site-trips": 207, "page-trips": 94, "home-header": 4, "account-button": 14, "accounts-switch": 25, "staging-site": 73, "photos-csp": 53,
  "photos-sync": 38, consent: 143, "photos-a11y": 380, "photos-account-delete": 82, "photos-export": 47, "photos-viewer": 79, "photos-camera": 85,
  "photos-measure": 69, "photos-scale": 39, "photos-delete": 75, "habits-browser": 68, "habits-paging": 5, "habits-member": 430, "habits-a11y": 152,
  "page-weight": 155, "legal-links": 174, "supplement-index": 163, monitor: 82, "analytics-scope": 102, "photos-access": 84, "photos-consent": 90,
  "where-do-you-rank": 310, "production-mode": 160, fonts: 24, privacy: 1, "no-network": 3,
};
const SECS_DEFAULT = 60;

// --- self-check: every browser suite in exactly one shard, every registered suite present ---
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".cache") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}
function selfCheck() {
  const problems = [];
  const browserFiles = walk(path.join(ROOT, "tests"), []).filter((f) => /\.browser\.js$/.test(f) || f === "tests/habits/browser.test.js");
  const where = {};
  for (const [shard, files] of Object.entries(SHARDS)) for (const f of files) (where[f] = where[f] || []).push(shard);
  for (const f of browserFiles) {
    if (!where[f] && !NOT_SHARDED.has(f)) problems.push(`orphan: ${f} is in no shard (add it to one shard in tests/run-browser.js)`);
  }
  for (const [f, shards] of Object.entries(where)) {
    if (shards.length > 1) problems.push(`duplicate: ${f} is in more than one shard (${shards.join(", ")})`);
    if (!fs.existsSync(path.join(ROOT, f)) && !EXPECTED_FAIL[f]) problems.push(`missing: ${f} is registered but does not exist`);
  }
  for (const f of Object.keys(EXPECTED_FAIL)) if (!where[f]) problems.push(`expected-fail: ${f} is on the expected-fail list but in no shard`);
  for (const f of SERIAL) if (!where[f]) problems.push(`serial: ${f} is in SERIAL but in no shard`);
  for (const [shard, files] of Object.entries(SHARDS)) if (!files.length && !MAY_BE_EMPTY.has(shard)) problems.push(`empty: shard '${shard}' has no suites`);
  return problems;
}

const arg = process.argv[2];
const problems = selfCheck();
if (arg === "--list") {
  console.log(JSON.stringify(SHARDS, null, 2));
  if (problems.length) { problems.forEach((p) => console.error("FAIL " + p)); process.exit(1); }
  process.exit(0);
}
let only = null;
if (arg === "--files") {
  only = String(process.argv[3] || "").split(",").map((f) => f.trim()).filter(Boolean);
  const registered = Object.values(SHARDS).flat(), bad = only.filter((f) => !registered.includes(f));
  if (!only.length || bad.length) { console.error("usage: node tests/run-browser.js --files <registered suite>[,...]" + (bad.length ? " (not in any shard: " + bad.join(", ") + ")" : "")); process.exit(2); }
}
if (!arg || (arg !== "all" && !only && !SHARDS[arg])) {
  console.error(`usage: node tests/run-browser.js <${Object.keys(SHARDS).join("|")}|all|--list|--files a,b>`);
  process.exit(2);
}
if (problems.length) {
  problems.forEach((p) => console.log("FAIL " + p));
  process.exit(1);
}

// --- bootstrap the pinned test dependencies (never browsers) ---
// (P11) also when axe-core or playwright doesn't resolve from the repo root, for example a half-installed node_modules
const resolves = (d) => { try { require.resolve(d, { paths: [ROOT] }); return true; } catch (e) { return false; } };
if (["playwright", "axe-core", "posthog-js"].some((d) => !fs.existsSync(path.join(ROOT, "node_modules", d))) || !resolves("axe-core") || !resolves("playwright")) {
  console.log("node_modules/playwright, axe-core or posthog-js is missing: npm ci --no-audit --no-fund");
  const r = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) { console.log("FAIL: npm ci failed"); process.exit(1); }
}

const PORT = +(process.env.PORT || 8765);
const JOBS_RAW = String(process.env.BROWSER_JOBS || "1").trim();
if (!/^[1-9]\d*$/.test(JOBS_RAW)) { console.log(`FAIL: BROWSER_JOBS must be a whole number of 1 or more (got '${JOBS_RAW}')`); process.exit(2); }
const JOBS = +JOBS_RAW;
const PORT_STRIDE = 10; // worker i serves on PORT + i * PORT_STRIDE, leaving the ports in between to its suites
const OUT = path.join(ROOT, "test-output");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portInUse(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}
function status(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", () => resolve(0));
    req.setTimeout(2000, () => { req.destroy(); resolve(0); });
  });
}

// One static server per worker: worker i serves the repo on PORT + i * PORT_STRIDE, and its suites get that BASE and
// PORT. The gap matters: photos-csp starts tests/serve-vercel.js on PORT+1.
const servers = [];
function stopServers() { for (const s of servers) if (s.proc && s.proc.exitCode === null) { try { s.proc.kill("SIGTERM"); } catch (e) {} } }
process.on("exit", stopServers);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stopServers(); process.exit(130); });

async function startServer(port) {
  const base = `http://localhost:${port}`;
  if (await portInUse(port)) throw new Error(`port ${port} is already in use; set PORT to a free port` + (JOBS > 1 ? ` (BROWSER_JOBS=${JOBS} uses ports ${Array.from({ length: JOBS }, (_, i) => PORT + i * PORT_STRIDE).join(", ")})` : ""));
  const proc = spawn("python3", ["-m", "http.server", String(port)], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  const srv = { port, base, proc };
  servers.push(srv);
  let err = "";
  proc.stderr.on("data", (d) => { err += d; });
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error(`the static server exited (${proc.exitCode}): ${err.trim().split("\n").pop() || ""}`);
    if ((await status(base + "/")) === 200) return srv;
    await sleep(250);
  }
  throw new Error(`the static server did not answer 200 on ${base}/`);
}

const suiteName = (f) => f.replace(/^tests\//, "").replace(/\.(browser|test)\.js$/, "").replace(/\//g, "-");

// buffered: with more than one worker, a suite's output is held and printed whole when it ends, so suites that run
// at the same time never interleave; the log file is written as it comes either way.
function runSuite(file, srv, buffered) {
  return new Promise((resolve) => {
    const name = suiteName(file), started = Date.now();
    const log = fs.createWriteStream(path.join(OUT, name + ".log"));
    const head = `\n=== ${name} (${file}) BASE=${srv.base}`;
    let text = "";
    if (!buffered) console.log(head);
    const child = spawn(process.execPath, [file], { cwd: ROOT, env: { ...process.env, BASE: srv.base, PORT: String(srv.port) }, stdio: ["ignore", "pipe", "pipe"] });
    const onData = (stream) => (d) => { if (!buffered) stream.write(d); log.write(d); text += d; };
    child.stdout.on("data", onData(process.stdout));
    child.stderr.on("data", onData(process.stderr));
    child.on("close", (code, signal) => {
      log.end();
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      if (buffered) process.stdout.write(head + `  (${secs}s; output held until it ended)\n` + text + (text.endsWith("\n") || !text ? "" : "\n"));
      const sums = [...text.matchAll(/(\d+)\s+passed,\s*(\d+)\s+failed/g)];
      const last = sums[sums.length - 1];
      const passed = last ? +last[1] : (text.match(/^\s*ok\b/gm) || []).length;
      const failed = last ? +last[2] : 0;
      const failLine = /^\s*FAIL\b/m.test(text);
      const exit = code === null ? `signal ${signal}` : code;
      const ok = code === 0 && !failLine && failed === 0 && passed > 0;
      const why = ok ? "" : [code !== 0 ? `exit ${exit}` : "", failLine ? "FAIL line" : "", failed ? `${failed} failed` : "", passed === 0 ? "0 passes" : ""].filter(Boolean).join(", ");
      resolve({ file, name, ok, passed, failed, exit, why, secs });
    });
  });
}

// One suite to a result row (expected-fail and not-written-yet handled as before).
async function runOne(shard, file, srv, buffered) {
  const xf = EXPECTED_FAIL[file];
  if (!fs.existsSync(path.join(ROOT, file))) {
    return { shard, file, name: suiteName(file), status: "XFAIL", passed: "-", failed: "-", exit: "-", secs: "0.0", note: `not written yet (expected-fail until ${xf})` };
  }
  const r = await runSuite(file, srv, buffered);
  let st = r.ok ? "PASS" : "FAIL", note = r.why;
  if (xf) {
    if (r.ok) { st = "XPASS"; note = `passes now: take it off the expected-fail list in tests/run-browser.js (${xf})`; }
    else { st = "XFAIL"; note = `expected-fail until ${xf}` + (r.why ? ` (${r.why})` : ""); }
  }
  return { shard, ...r, status: st, note };
}

// A shard's suites. BROWSER_JOBS=1: one after another in table order, output streamed (as before). More: a pool of
// BROWSER_JOBS workers takes the suites not in SERIAL, longest first (SECS); once the pool has drained, the SERIAL
// suites run one at a time with nothing else running. Results come back in table order either way.
async function runShard(shard, files) {
  if (JOBS === 1) {
    const out = [];
    for (const f of files) out.push(await runOne(shard, f, servers[0], false));
    return out;
  }
  const est = (f) => (SECS[suiteName(f)] != null ? SECS[suiteName(f)] : SECS_DEFAULT);
  const longestFirst = (a, b) => est(b) - est(a) || files.indexOf(a) - files.indexOf(b);
  const queue = files.filter((f) => !SERIAL.has(f)).sort(longestFirst), solo = files.filter((f) => SERIAL.has(f)).sort(longestFirst);
  const done = new Map();
  await Promise.all(servers.slice(0, Math.max(1, Math.min(JOBS, queue.length))).map(async (srv) => {
    while (queue.length) { const f = queue.shift(); done.set(f, await runOne(shard, f, srv, true)); }
  }));
  if (solo.length) console.log(`\n--- ${shard}: the pool has drained; ${solo.map(suiteName).join(", ")} run${solo.length === 1 ? "s" : ""} alone (SERIAL)`);
  for (const f of solo) done.set(f, await runOne(shard, f, servers[0], false));
  return files.map((f) => done.get(f));
}

(async () => {
  const shards = arg === "all" ? Object.keys(SHARDS) : only ? Object.keys(SHARDS).filter((sh) => SHARDS[sh].some((f) => only.includes(f))) : [arg];
  const results = [];
  try {
    const most = Math.max(1, ...shards.map((sh) => SHARDS[sh].filter((f) => (!only || only.includes(f)) && !SERIAL.has(f)).length));
    for (let i = 0; i < Math.min(JOBS, most); i++) await startServer(PORT + i * PORT_STRIDE);
    console.log(`serving ${ROOT} on ${servers.map((s) => s.base).join(", ")}` + (JOBS > 1 ? ` (BROWSER_JOBS=${JOBS}: up to ${servers.length} suites at a time; SERIAL suites alone)` : ""));
    for (const shard of shards) {
      if (!SHARDS[shard].length) { console.log(`\nshard '${shard}' has no suites yet`); continue; }
      const files = SHARDS[shard].filter((f) => !only || only.includes(f));
      results.push(...(await runShard(shard, files)));
    }
  } catch (e) {
    console.log(`FAIL: ${e.message}`);
    stopServers();
    process.exit(1);
  }
  stopServers();

  const rows = [["shard", "suite", "result", "passed", "failed", "exit", "secs", "note"]].concat(
    results.map((r) => [r.shard, r.name, r.status, String(r.passed), String(r.failed), String(r.exit), r.secs, r.note || ""]));
  const w = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
  if (results.length) console.log("\n" + rows.map((row) => row.map((c, i) => (i === row.length - 1 ? c : c.padEnd(w[i]))).join("  ").trimEnd()).join("\n"));
  const bad = results.filter((r) => r.status === "FAIL" || r.status === "XPASS");
  const summary = `${results.filter((r) => r.status === "PASS").length} suites passed, ${bad.length} failed, ` +
    `${results.filter((r) => r.status === "XFAIL").length} expected-fail (shards: ${shards.join(", ")})`;
  fs.writeFileSync(path.join(OUT, `run-browser-${arg}.txt`), rows.map((r) => r.join("\t")).join("\n") + "\n" + summary + "\n");
  console.log("\n" + summary);
  process.exit(bad.length ? 1 : 0);
})();
