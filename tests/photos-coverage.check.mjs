// The photo fix-to-test map check. tests/photos-coverage.json maps each fix id of the Progress photos plan (F<part>.<n>)
// to the named checks that prove it ({ suite, name }: suite is the run-suite or run-browser log name), or to the string
// "DEFERRED: <decision ref>" when a Tony decision defers the fix. This script runs nothing: it reads the suites' logs
// (test-output/<suite>.log, written by tests/run-suite.mjs and tests/run-browser.js), so those suites must have run
// first. It exits 1 when a mapped suite has no log, a mapped name is missing from a log of its suite, a mapped name
// appears on a FAIL line, or the map itself is malformed; otherwise it prints one line per fix id and exits 0.
//   node tests/photos-coverage.check.mjs [--map <json>] [--logs <dir>]   (defaults: tests/photos-coverage.json, test-output)
//   node tests/photos-coverage.check.mjs --validate                       the map's shape and suite names only, no logs
// Logs: every <suite>.log under --logs, at any depth (CI downloads each job's test-output into its own folder), plus
// the per-time-zone copies static.sh writes (<suite>-utc.log, <suite>-los-angeles.log, <suite>-auckland.log). A name
// must pass in every one of them. Passing lines: "  ok  <name>" (any leading spaces) and "PASS <name>"; failing lines:
// "FAIL <name>". A logged name matches a mapped one when it is equal, or is the mapped name followed by " (" or " ["
// (suites add measured values in brackets).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TZ_TAGS = ["utc", "los-angeles", "auckland"];          // RUN_SUITE_TAG values in tests/ci/static.sh
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? path.resolve(args[i + 1]) : d; };
const MAP = opt("--map", path.join(ROOT, "tests/photos-coverage.json"));
const LOGS = opt("--logs", path.join(ROOT, "test-output"));
const problems = [];

// ---------- the map ----------
let map;
try { map = JSON.parse(readFileSync(MAP, "utf8")); } catch (e) { console.log("FAIL cannot read " + MAP + ": " + e.message); process.exit(1); }
const fixes = map && typeof map.fixes === "object" && !Array.isArray(map.fixes) ? map.fixes : null;
if (!fixes) { console.log("FAIL " + MAP + " has no \"fixes\" object"); process.exit(1); }
for (const [id, v] of Object.entries(fixes)) {
  if (!/^F\d+\.\d+$/.test(id)) problems.push(`${id}: a fix id looks like F<part>.<n>`);
  if (typeof v === "string") { if (!/^DEFERRED: \S.*/.test(v)) problems.push(`${id}: a string entry must be "DEFERRED: <decision ref>" (got ${JSON.stringify(v)})`); continue; }
  if (!Array.isArray(v) || !v.length) { problems.push(`${id}: needs at least one { suite, name } check, or "DEFERRED: <decision ref>"`); continue; }
  v.forEach((c, i) => { if (!c || typeof c.suite !== "string" || !/^[A-Za-z0-9._-]+$/.test(c.suite) || typeof c.name !== "string" || !c.name.trim()) problems.push(`${id}[${i}]: needs { suite, name } (suite: a log name)`); });
}
// "fixCounts": { "F1": 14, ... } (optional) is how many fixes each part's Fixes list has: every id F<part>.1 to
// F<part>.<count> must be in "fixes", and no id outside those ranges may be.
if (map.fixCounts !== undefined) {
  const fc = map.fixCounts;
  if (!fc || typeof fc !== "object" || Array.isArray(fc) || !Object.entries(fc).every(([p, c]) => /^F\d+$/.test(p) && Number.isInteger(c) && c > 0)) problems.push("fixCounts must map F<part> to a positive whole number");
  else {
    Object.entries(fc).forEach(([p, c]) => { for (let i = 1; i <= c; i++) if (!(p + "." + i in fixes)) problems.push(`${p}.${i}: missing from "fixes" (fixCounts gives ${p} ${c} fixes)`); });
    Object.keys(fixes).forEach((id) => { const [p, i] = id.split("."); if (!(p in fc) || +i > fc[p]) problems.push(`${id}: outside fixCounts (${p} has ${fc[p] || 0} fixes)`); });
  }
}
const checks = Object.entries(fixes).flatMap(([id, v]) => (Array.isArray(v) ? v.filter((c) => c && c.suite && c.name).map((c) => ({ id, suite: c.suite, name: c.name.trim() })) : []));

if (args.includes("--validate")) {
  // every mapped suite must be a log some runner writes: a run-suite name in package.json, or a run-browser suite
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const known = new Set();
  Object.values(pkg.scripts || {}).forEach((s) => { for (const m of String(s).matchAll(/run-suite\.mjs\s+([A-Za-z0-9._-]+)/g)) known.add(m[1]); });
  const list = spawnSync(process.execPath, [path.join(ROOT, "tests/run-browser.js"), "--list"], { cwd: ROOT, encoding: "utf8" });
  try { Object.values(JSON.parse(list.stdout)).flat().forEach((f) => known.add(f.replace(/^tests\//, "").replace(/\.(browser|test)\.js$/, "").replace(/\//g, "-"))); } catch (e) { problems.push("run-browser.js --list did not print JSON"); }
  checks.forEach((c) => { if (!known.has(c.suite)) problems.push(`${c.id}: suite '${c.suite}' is not written by any package.json run-suite entry or run-browser shard`); });
  problems.forEach((p) => console.log("FAIL " + p));
  console.log(`photos coverage map: ${Object.keys(fixes).length} fix ids, ${checks.length} checks` + (problems.length ? "" : ", valid"));
  process.exit(problems.length ? 1 : 0);
}

// ---------- the logs ----------
function walk(dir, out) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith(".log")) out.push(p);
  }
  return out;
}
const all = walk(LOGS, []);
const logsOf = (suite) => all.filter((f) => [suite + ".log", ...TZ_TAGS.map((t) => suite + "-" + t + ".log")].includes(path.basename(f)));
function parse(file) {
  const passed = [], failed = [];
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line) => {
    let m = /^\s*ok\s+(.*?)\s*$/.exec(line) || /^\s*PASS[:\s]\s*(.*?)\s*$/.exec(line);
    if (m) { passed.push(m[1]); return; }
    m = /^\s*FAIL[:\s]\s*(.*?)\s*$/.exec(line);
    if (m) failed.push(m[1]);
  });
  return { passed, failed };
}
const same = (logged, name) => logged === name || logged.startsWith(name + " (") || logged.startsWith(name + " [");
const parsed = new Map();
const missingSuites = new Set();
for (const c of checks) {
  const files = logsOf(c.suite);
  if (!files.length) { if (!missingSuites.has(c.suite)) { missingSuites.add(c.suite); problems.push(`suite '${c.suite}': no log (${path.relative(ROOT, LOGS) || LOGS}/${c.suite}.log); run it first`); } c.bad = true; continue; }
  for (const f of files) {
    if (!parsed.has(f)) parsed.set(f, parse(f));
    const { passed, failed } = parsed.get(f), rel = path.relative(ROOT, f);
    if (failed.some((l) => same(l, c.name))) { problems.push(`${c.id}: '${c.name}' FAILED in ${rel}`); c.bad = true; }
    else if (!passed.some((l) => same(l, c.name))) { problems.push(`${c.id}: '${c.name}' is not in ${rel}`); c.bad = true; }
  }
}
for (const [id, v] of Object.entries(fixes)) {
  if (typeof v === "string") { console.log(`  ok   ${id}: ${v}`); continue; }
  const mine = checks.filter((c) => c.id === id);
  const good = mine.filter((c) => !c.bad).length;
  console.log(`${good === mine.length && good > 0 ? "  ok  " : "  FAIL"} ${id}: ${good} of ${mine.length} checks pass`);
}
problems.forEach((p) => console.log("FAIL " + p));
const n = Object.keys(fixes).length, deferred = Object.values(fixes).filter((v) => typeof v === "string").length;
console.log(`\nphotos coverage: ${n} fix ids (${deferred} deferred), ${checks.length} checks, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
