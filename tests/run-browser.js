// Runs the Playwright browser suites, one shard at a time, against this repo served on localhost.
//   node tests/run-browser.js <shard>     one of the shards below
//   node tests/run-browser.js all         every shard, in order
//   node tests/run-browser.js --list      prints the shard table as JSON (tests/ci/list-tests.js reads it)
//   node tests/run-browser.js --files a,b only these registered suites, in shard order (package.json "test:photos")
// Env: PORT (default 8765) is where the repo is served; each suite gets BASE=http://localhost:$PORT.
//
// Before running, it checks that every tests/**/*.browser.js file and tests/habits/browser.test.js is in exactly one
// shard (NOT_SHARDED lists the exceptions), and that every registered file exists (a suite on the expected-fail list may not exist yet). Any problem
// exits 1 and names the file. If node_modules/playwright, axe-core or posthog-js is missing it runs
// `npm ci --no-audit --no-fund` first; it never installs browsers.
//
// Each suite's output is streamed and written to test-output/<suite>.log. A suite counts as failed when it exits
// non-zero, prints a line starting with FAIL, reports a non-zero "failed" count, or reports 0 passes. A suite on the
// expected-fail list that fails is shown as XFAIL and does not fail the run; one that passes is shown as XPASS and
// fails the run, so it gets taken off the list. Only the 'launch' shard may be empty.
"use strict";
const fs = require("fs"), path = require("path"), net = require("net"), http = require("http");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SHARDS = {
  members: ["tests/members.browser.js", "tests/members-access.browser.js", "tests/a11y-members.browser.js"],
  flows: ["tests/members-saves.browser.js", "tests/members-replace.browser.js", "tests/members-start.browser.js",
    "tests/save-consistency.browser.js", "tests/weight-prefill.browser.js", "tests/room-first-visit.browser.js",
    "tests/signin.browser.js"],
  tools: ["tests/body.browser.js", "tests/muscle-map.browser.js", "tests/staging-site.browser.js",
    "tests/site-trips.browser.js", "tests/accounts-switch.browser.js",
    "tests/photos-focus.browser.js",
    "tests/photos-delete.browser.js",
    "tests/photos-account-delete.browser.js",
    "tests/photos-export.browser.js",
    "tests/photos-viewer.browser.js",
    "tests/photos-scale.browser.js",
    "tests/photos-camera.browser.js",
    "tests/photos-measure.browser.js",
    "tests/photos-loaders.browser.js",
    "tests/photos-sync.browser.js",
    "tests/photos-usage.browser.js",
    "tests/photos-reports.browser.js"],
  habits: ["tests/habits/browser.test.js", "tests/habits/paging.browser.js", "tests/habits/member.browser.js", "tests/habits/a11y.browser.js"],
  launch: ["tests/analytics-scope.browser.js", "tests/production-mode.browser.js", "tests/monitor.browser.js", "tests/page-weight.browser.js", "tests/consent.browser.js", "tests/legal-links.browser.js",
    "tests/photos-csp.browser.js",
    "tests/photos-access.browser.js",
    "tests/photos-consent.browser.js",
    "tests/photos-a11y.browser.js",
    "tests/privacy.browser.js"],
};
// Suites known to fail until the named fix lands: suite -> id of the fix that turns it green.
const EXPECTED_FAIL = {
};
const MAY_BE_EMPTY = new Set(["launch"]);
// Browser suites deliberately in no shard: the live smoke test talks to the real site (package.json "test:live").
const NOT_SHARDED = new Set(["tests/live-smoke.browser.js"]);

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
const BASE = `http://localhost:${PORT}`;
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

let server = null;
function stopServer() { if (server && server.exitCode === null) { try { server.kill("SIGTERM"); } catch (e) {} } }
process.on("exit", stopServer);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stopServer(); process.exit(130); });

async function startServer() {
  if (await portInUse(PORT)) throw new Error(`port ${PORT} is already in use; set PORT to a free port`);
  server = spawn("python3", ["-m", "http.server", String(PORT)], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  server.stderr.on("data", (d) => { err += d; });
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error(`the static server exited (${server.exitCode}): ${err.trim().split("\n").pop() || ""}`);
    if ((await status(BASE + "/")) === 200) return;
    await sleep(250);
  }
  throw new Error(`the static server did not answer 200 on ${BASE}/`);
}

const suiteName = (f) => f.replace(/^tests\//, "").replace(/\.(browser|test)\.js$/, "").replace(/\//g, "-");

function runSuite(file) {
  return new Promise((resolve) => {
    const name = suiteName(file), started = Date.now();
    const log = fs.createWriteStream(path.join(OUT, name + ".log"));
    let text = "";
    console.log(`\n=== ${name} (${file}) BASE=${BASE}`);
    const child = spawn(process.execPath, [file], { cwd: ROOT, env: { ...process.env, BASE, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
    const onData = (stream) => (d) => { stream.write(d); log.write(d); text += d; };
    child.stdout.on("data", onData(process.stdout));
    child.stderr.on("data", onData(process.stderr));
    child.on("close", (code, signal) => {
      log.end();
      const sums = [...text.matchAll(/(\d+)\s+passed,\s*(\d+)\s+failed/g)];
      const last = sums[sums.length - 1];
      const passed = last ? +last[1] : (text.match(/^\s*ok\b/gm) || []).length;
      const failed = last ? +last[2] : 0;
      const failLine = /^\s*FAIL\b/m.test(text);
      const exit = code === null ? `signal ${signal}` : code;
      const ok = code === 0 && !failLine && failed === 0 && passed > 0;
      const why = ok ? "" : [code !== 0 ? `exit ${exit}` : "", failLine ? "FAIL line" : "", failed ? `${failed} failed` : "", passed === 0 ? "0 passes" : ""].filter(Boolean).join(", ");
      resolve({ file, name, ok, passed, failed, exit, why, secs: ((Date.now() - started) / 1000).toFixed(1) });
    });
  });
}

(async () => {
  const shards = arg === "all" ? Object.keys(SHARDS) : only ? Object.keys(SHARDS).filter((sh) => SHARDS[sh].some((f) => only.includes(f))) : [arg];
  const results = [];
  try {
    await startServer();
    console.log(`serving ${ROOT} on ${BASE}`);
    for (const shard of shards) {
      if (!SHARDS[shard].length) { console.log(`\nshard '${shard}' has no suites yet`); continue; }
      for (const file of SHARDS[shard]) {
        if (only && !only.includes(file)) continue;
        const xf = EXPECTED_FAIL[file];
        if (!fs.existsSync(path.join(ROOT, file))) {
          results.push({ shard, file, name: suiteName(file), status: "XFAIL", passed: "-", failed: "-", exit: "-", secs: "0.0", note: `not written yet (expected-fail until ${xf})` });
          continue;
        }
        const r = await runSuite(file);
        let st = r.ok ? "PASS" : "FAIL", note = r.why;
        if (xf) {
          if (r.ok) { st = "XPASS"; note = `passes now: take it off the expected-fail list in tests/run-browser.js (${xf})`; }
          else { st = "XFAIL"; note = `expected-fail until ${xf}` + (r.why ? ` (${r.why})` : ""); }
        }
        results.push({ shard, ...r, status: st, note });
      }
    }
  } catch (e) {
    console.log(`FAIL: ${e.message}`);
    stopServer();
    process.exit(1);
  }
  stopServer();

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
