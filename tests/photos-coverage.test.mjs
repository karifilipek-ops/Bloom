// tests/photos-coverage.check.mjs, the photo fix-to-test map check, run on fixture maps and logs in a temporary folder,
// plus the real tests/photos-coverage.json in --validate mode and with its fixCounts; tests/run-suite.mjs, the
// package.json entries and test:photos, the photo harness decision and the CI gate step (F12). No browser, no database,
// no network.
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = path.join(ROOT, "tests/photos-coverage.check.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const tmp = mkdtempSync(path.join(tmpdir(), "bm-photos-coverage-"));
// one case: its own folder with map.json and a logs/ folder; returns the check's exit code and output
let n = 0;
function run(map, logs, extra) {
  const dir = path.join(tmp, "case" + (++n)), logDir = path.join(dir, "logs");
  mkdirSync(logDir, { recursive: true });
  writeFileSync(path.join(dir, "map.json"), typeof map === "string" ? map : JSON.stringify(map));
  Object.entries(logs).forEach(([f, text]) => { mkdirSync(path.dirname(path.join(logDir, f)), { recursive: true }); writeFileSync(path.join(logDir, f), text); });
  const r = spawnSync(process.execPath, [CHECK, "--map", path.join(dir, "map.json"), "--logs", logDir].concat(extra || []), { encoding: "utf8" });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
const MAP = { fixes: { "F1.1": [{ suite: "body", name: "the photo saves" }, { suite: "fake", name: "the fake keeps both sides" }], "F2.1": "DEFERRED: D26 (Tony)" } };
const LOGS = {
  "body.log": "1. Photos\n  ok   the photo saves (12 ms)\n  ok   something else\n\n2 passed, 0 failed\n",
  "fake.log": "  ok   the fake keeps both sides\n1 passed, 0 failed\n",
};
try {
  let r = run(MAP, LOGS);
  ok(r.code === 0 && /F2\.1: DEFERRED: D26/.test(r.out), "every mapped name passing in its log (and a DEFERRED entry) exits 0");
  ok(r.code === 0 && /F1\.1: 2 of 2 checks pass/.test(r.out), "lines with leading spaces ('  ok   name') are matched, and a ' (measured value)' suffix is allowed");
  r = run({ fixes: { "F1.1": [{ suite: "body", name: "the photo saves now" }] } }, LOGS);
  ok(r.code === 1 && /not in/.test(r.out), "a mapping renamed in a copy of the map exits 1 (the name is not in the log)");
  r = run({ fixes: { "F1.1": [{ suite: "body", name: "the photo" }] } }, LOGS);
  ok(r.code === 1, "a mapped name that is only the start of a logged name (no bracket after it) does not count");
  r = run(MAP, { "body.log": LOGS["body.log"] });
  ok(r.code === 1 && /suite 'fake': no log/.test(r.out), "a missing test-output/<suite>.log for a mapped suite exits 1");
  r = run(MAP, Object.assign({}, LOGS, { "fake.log": "  FAIL the fake keeps both sides\n0 passed, 1 failed\n" }));
  ok(r.code === 1 && /FAILED/.test(r.out), "a mapped name on a '  FAIL' line exits 1");
  r = run(MAP, Object.assign({}, LOGS, { "fake-utc.log": LOGS["fake.log"], "fake-auckland.log": "  FAIL the fake keeps both sides\n" }));
  ok(r.code === 1 && /fake-auckland\.log/.test(r.out), "static.sh's per-time-zone logs are read too: a name failing in one of them exits 1");
  r = run(MAP, { "nested/test-output-db/body.log": LOGS["body.log"], "fake.log": LOGS["fake.log"] });
  ok(r.code === 0, "logs in sub-folders are found (CI downloads each job's test-output into its own folder)");
  r = run(MAP, Object.assign({}, LOGS, { "fake-supabase-max-rows.log": "  FAIL the fake keeps both sides\n" }));
  ok(r.code === 0, "another suite's log whose name starts with the suite's name is not read as that suite");
  r = run({ fixes: { "F1.1": [{ suite: "db", name: "the guard refuses" }] } }, { "db.log": "PASS the guard refuses\n" });
  ok(r.code === 0, "a PASS line counts as passing");
  r = run({ fixes: { "F1.1": "DEFERRED" } }, LOGS);
  ok(r.code === 1, "a deferral without a decision ref exits 1");
  r = run({ fixes: { "F1.1": [] } }, LOGS);
  ok(r.code === 1, "a fix id with no checks exits 1");
  r = run({ fixes: { "photos-1": [{ suite: "body", name: "the photo saves" }] } }, LOGS);
  ok(r.code === 1, "a fix id that isn't F<part>.<n> exits 1");
  r = run("{ not json", LOGS);
  ok(r.code === 1, "a map that isn't JSON exits 1");
  r = run({ fixes: { "F1.1": [{ suite: "no-such-suite", name: "x" }] } }, {}, ["--validate"]);
  ok(r.code === 1 && /not written by any/.test(r.out), "--validate: a suite that no runner writes exits 1");
  const real = spawnSync(process.execPath, [CHECK, "--validate"], { cwd: ROOT, encoding: "utf8" });
  ok(real.status === 0, "--validate: tests/photos-coverage.json is well formed and names only suites that are run (" + (real.stdout || "").trim().split("\n").pop() + ")");

  // fixCounts: the whole list of fix ids
  const FC = { fixCounts: { F1: 2 }, fixes: { "F1.1": MAP.fixes["F1.1"], "F1.2": "DEFERRED: D26 (Tony)" } };
  r = run(FC, LOGS);
  ok(r.code === 0, "fixCounts: a map that lists every fix id in its counts exits 0");
  r = run({ fixCounts: { F1: 3 }, fixes: FC.fixes }, LOGS);
  ok(r.code === 1 && /F1\.3: missing/.test(r.out), "fixCounts: a fix id inside a part's count that the map leaves out exits 1");
  r = run({ fixCounts: { F1: 1 }, fixes: FC.fixes }, LOGS);
  ok(r.code === 1 && /F1\.2: outside fixCounts/.test(r.out), "fixCounts: a fix id past its part's count exits 1");
  const realMap = JSON.parse(readFileSync(path.join(ROOT, "tests/photos-coverage.json"), "utf8"));
  const parts = Object.keys(realMap.fixCounts || {}), total = Object.values(realMap.fixCounts || {}).reduce((a, b) => a + b, 0);
  const every = parts.every((p) => Array.from({ length: realMap.fixCounts[p] }, (_, i) => p + "." + (i + 1)).every((id) => id in realMap.fixes));
  ok(parts.join() === Array.from({ length: 12 }, (_, i) => "F" + (i + 1)).join() && every && Object.keys(realMap.fixes).length === total && real.status === 0,
    "tests/photos-coverage.json has fixCounts for F1 to F12 and maps every fix id in them (" + total + " fix ids)");

  // tests/run-suite.mjs: the logs the check reads
  const RS = path.join(ROOT, "tests/run-suite.mjs"), OUT = path.join(ROOT, "test-output"), nm = "zz-coverage-selftest-" + process.pid;
  const rs = spawnSync(process.execPath, [RS, nm, process.execPath, "-e", "console.log('  ok   a named check'); console.error('to stderr'); process.exit(3)"], { encoding: "utf8", env: Object.assign({}, process.env, { RUN_SUITE_TAG: "" }) });
  const logA = path.join(OUT, nm + ".log"), textA = existsSync(logA) ? readFileSync(logA, "utf8") : "";
  ok(rs.status === 3 && /  ok   a named check/.test(textA) && /to stderr/.test(textA) && /a named check/.test(rs.stdout), "run-suite writes the command's output to test-output/<name>.log and passes its exit code through");
  const rt = spawnSync(process.execPath, [RS, nm, process.execPath, "-e", "console.log('  ok   tagged')"], { encoding: "utf8", env: Object.assign({}, process.env, { RUN_SUITE_TAG: "utc" }) });
  const logB = path.join(OUT, nm + "-utc.log");
  ok(rt.status === 0 && existsSync(logB) && /tagged/.test(readFileSync(logB, "utf8")), "run-suite with RUN_SUITE_TAG writes test-output/<name>-<tag>.log (static.sh's per-time-zone logs)");
  [logA, logB].forEach((f) => rmSync(f, { force: true }));

  // package.json: every test entry through run-suite; test:photos runs what the map names and ends with the check
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")), S = pkg.scripts || {};
  const steps = (k) => String(S[k] || "").split("&&").map((x) => x.trim()).filter(Boolean);
  const bare = ["test", "test:db", "test:photos"].flatMap((k) => steps(k).map((x) => [k, x])).filter(([k, x]) => /^node tests\//.test(x) && !/^node tests\/run-suite\.mjs /.test(x) && !(k === "test:photos" && x === "node tests/photos-coverage.check.mjs"));
  ok(bare.length === 0 && ["test", "test:db", "test:photos"].every((k) => steps(k).some((x) => /^node tests\/run-suite\.mjs /.test(x))),
    "every node test in npm test, test:db and test:photos runs through tests/run-suite.mjs" + (bare.length ? " (not: " + bare.map(([k, x]) => k + ": " + x).join("; ") + ")" : ""));
  const ph = steps("test:photos"), ran = new Set();
  ph.forEach((x) => {
    const m = /^node tests\/run-suite\.mjs ([A-Za-z0-9._-]+) (.*)$/.exec(x); if (!m) return;
    ran.add(m[1]);
    const f = /tests\/run-browser\.js --files (\S+)/.exec(m[2]);
    if (f) f[1].split(",").forEach((file) => ran.add(file.replace(/^tests\//, "").replace(/\.(browser|test)\.js$/, "").replace(/\//g, "-")));
  });
  const named = [...new Set(Object.values(realMap.fixes).filter(Array.isArray).flat().map((c) => c.suite))], notRun = named.filter((s) => !ran.has(s));
  ok(named.length > 0 && notRun.length === 0, "test:photos runs every suite the coverage map names, each through run-suite (browser suites through run-browser.js --files)" + (notRun.length ? " (missing: " + notRun.join(", ") + ")" : " (" + named.length + " suites)"));
  ok(ph[ph.length - 1] === "node tests/photos-coverage.check.mjs", "test:photos ends with node tests/photos-coverage.check.mjs");

  // the harness decision (F12): photo tests live on tests/fake-supabase.js, never on members-harness.js
  const mh = readFileSync(path.join(ROOT, "tests/members-harness.js"), "utf8");
  ok(!/\/storage\/v1|progress_photo|photo_consents|save_progress_photo|photo_usage/.test(mh), "members-harness.js has no Storage or photo-table routes (photo tests live on tests/fake-supabase.js)");
  const suites = readdirSync(path.join(ROOT, "tests")).filter((f) => /^photos-.*\.browser\.js$/.test(f)).concat(["body.browser.js"]);
  const offHarness = suites.filter((f) => { const t = readFileSync(path.join(ROOT, "tests", f), "utf8"); return /members-harness/.test(t) || !/require\("\.\/(photos-harness|fake-supabase)(\.js)?"\)/.test(t); });
  ok(suites.length > 10 && offHarness.length === 0, "every photo browser suite runs on tests/fake-supabase.js (directly or through photos-harness.js) and none on members-harness.js" + (offHarness.length ? " (not: " + offHarness.join(", ") + ")" : " (" + suites.length + " suites)"));

  // CI: the main-checks gate runs this check over every job's logs
  const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const gate = ci.slice(ci.indexOf("\n  main-checks:"));
  const iCheckout = gate.indexOf("uses: actions/checkout@v4"), iDownload = gate.indexOf("path: test-output-all"), iRun = gate.indexOf("run: node tests/photos-coverage.check.mjs --logs test-output-all");
  ok(gate.length > 20 && iCheckout > 0 && iDownload > iCheckout && iRun > iDownload && /pattern: test-output-\*/.test(gate),
    "ci.yml's main-checks checks out the repo and runs node tests/photos-coverage.check.mjs --logs test-output-all after downloading every job's test-output");
  const runStep = gate.slice(gate.lastIndexOf("\n      - ", iRun), iRun);
  const iGate = gate.indexOf("!contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled')");
  ok(iGate > 0 && iGate < iRun && !/\bif:/.test(runStep) && !/always\(\)/.test(gate.slice(iGate, iRun)) && /needs: \[[^\]]*static-unit[^\]]*db[^\]]*browser/.test(gate),
    "the coverage step runs only when no needed job failed or was cancelled (a red suite is reported once, by its own job and the gate)");
} catch (e) { fail++; console.log("  FAIL crashed:", e && e.stack || e); }
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
