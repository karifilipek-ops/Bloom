// tests/photos-coverage.check.mjs, the photo fix-to-test map check, run on fixture maps and logs in a temporary folder,
// plus the real tests/photos-coverage.json in --validate mode. No browser, no database, no network.
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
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
} catch (e) { fail++; console.log("  FAIL crashed:", e && e.stack || e); }
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
