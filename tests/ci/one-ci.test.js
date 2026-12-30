// One CI: .github/workflows/ci.yml is the only workflow that runs the test suites, and the test dependencies are
// pinned in one place (the root package.json).
//  - .github/workflows/ holds only ci.yml, supplement-check.yml, members-nightly.yml and ops-watch.yml;
//  - no workflow other than ci.yml and members-nightly.yml runs npm test, a tests/ci script or a `node tests/...`
//    command, except ops-watch.yml running exactly `node tests/live-smoke.browser.js`;
//  - tests/package.json, tests/package-lock.json and scripts/run-browser-tests.sh do not exist;
//  - package.json devDependencies pin playwright, axe-core, path-to-regexp and posthog-js to exact versions;
//  - the required gate: only a pull_request run into main reports the check 'main-checks' (a push, manual or other
//    run reports the gate under another name, so it can never stand in for a red pull_request run); the gate runs
//    always, needs every other ci.yml job and fails on a failed or cancelled one; behind-main runs on every
//    pull_request into main; no other job anywhere is called main-checks;
//  - ci.yml runs on pull_request types opened, synchronize, reopened and labeled (labelling a PR 'launch' starts a run);
//  - every line under tests/ that reads the REQUIRE_DB variable also accepts REQUIRE_PG; every harness that the
//    "test:db" script or tests/ci/db.sh runs has the CI / REQUIRE_PG / REQUIRE_DB guard that fails with
//    "FAIL: Postgres required", and every SKIP exit under tests/ comes right after that guard;
//  - no browser suite hard-codes a port (C20): in the suites and the tests/ modules they load, a localhost port appears
//    only as the fallback of process.env.BASE or PORT, no fixed port is listened on, no static server is started, and
//    every suite reads BASE (or serves the repo itself through Playwright routing, so it contacts no server).
// Run: node tests/ci/one-ci.test.js
"use strict";
const fs = require("fs"), path = require("path");
const { stripComments, nodeRuns } = require("./ci-runs");

const ROOT = path.join(__dirname, "..", "..");
const SELF = path.relative(ROOT, __filename).split(path.sep).join("/");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

console.log("- workflows");
const WF = ".github/workflows";
const ALLOWED = ["ci.yml", "supplement-check.yml", "members-nightly.yml", "ops-watch.yml"];
const wfFiles = exists(WF) ? fs.readdirSync(path.join(ROOT, WF)).sort() : [];
ok(wfFiles.includes("ci.yml"), `${WF}/ci.yml exists`);
wfFiles.forEach((f) => ok(ALLOWED.includes(f), `${WF}/${f} is an allowed workflow (${ALLOWED.join(", ")})`));

const RUNS_TESTS = [/\bnpm\s+(?:run\s+)?test\b/, /\bnpm\s+run\s+test:/, /\bnode\s+(?:\.\/)?tests\//, /\btests\/ci\//, /\bnpx\s+playwright\s+test\b/];
const LIVE_SMOKE = "node tests/live-smoke.browser.js";
wfFiles.filter((f) => f !== "ci.yml" && f !== "members-nightly.yml").forEach((f) => {
  let text = fs.readFileSync(path.join(ROOT, WF, f), "utf8");
  if (f === "ops-watch.yml") text = text.split(LIVE_SMOKE).join("");
  const hit = RUNS_TESTS.find((re) => re.test(text));
  ok(!hit, `${WF}/${f} runs no test suite` + (f === "ops-watch.yml" ? ` (other than ${LIVE_SMOKE})` : "") + (hit ? ` (matched ${hit})` : ""));
});

console.log("- one place for test dependencies");
["tests/package.json", "tests/package-lock.json", "scripts/run-browser-tests.sh"].forEach((f) => ok(!exists(f), `${f} does not exist`));
const pkg = JSON.parse(read("package.json"));
["playwright", "axe-core", "path-to-regexp", "posthog-js"].forEach((d) => {
  const v = (pkg.devDependencies || {})[d];
  ok(typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v), `package.json devDependencies pins ${d} to an exact version (${v})`);
});

// --- a small reader for the workflow files: block mappings, flow and block lists, quoted and block scalars ---
function yamlScalar(raw) {
  raw = raw.trim();
  let m;
  if ((m = raw.match(/^"((?:[^"\\]|\\.)*)"/))) return JSON.parse('"' + m[1] + '"');
  if ((m = raw.match(/^'((?:[^']|'')*)'/))) return m[1].replace(/''/g, "'");
  return raw.replace(/\s+#.*$/, "");
}
// The entries of the mapping in `lines` (its shallowest indent): [{ key, value, body }]; body holds the deeper lines.
function yamlMap(lines) {
  const out = []; let ind = -1;
  for (const l of lines) {
    if (/^\s*(#.*)?$/.test(l)) { if (out.length) out[out.length - 1].body.push(l); continue; }
    const n = l.match(/^ */)[0].length;
    if (ind < 0) ind = n;
    if (n < ind) break;
    if (n > ind) { if (out.length) out[out.length - 1].body.push(l); continue; }
    const m = l.slice(n).match(/^("[^"]*"|'[^']*'|[^\s"'#:-][^:#]*?)\s*:(?:\s+(.*))?$/);
    out.push(m ? { key: m[1].replace(/^["']|["']$/g, ""), value: m[2] || "", body: [] } : { key: null, value: l.trim(), body: [] });
  }
  return out;
}
const yamlGet = (entries, key) => (entries || []).find((e) => e.key === key);
const yamlKids = (e) => (e ? yamlMap(e.body) : []);
// A scalar value, with folded (>) and literal (|) block scalars joined.
function yamlText(e) {
  if (!e) return undefined;
  if (/^[>|][-+]?\s*(#.*)?$/.test(e.value.trim())) {
    const ls = e.body.filter((l) => l.trim() !== "").map((l) => l.trim());
    return e.value.trim()[0] === ">" ? ls.join(" ") : ls.join("\n");
  }
  return yamlScalar(e.value);
}
function yamlList(e) {
  if (!e) return null;
  const v = yamlScalar(e.value);
  if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(",").map((s) => yamlScalar(s)).filter((s) => s !== "");
  if (v === "") return e.body.filter((l) => /^\s*-\s+/.test(l)).map((l) => yamlScalar(l.replace(/^\s*-\s+/, "")));
  return [v];
}

// --- GitHub Actions expressions: literals, the context values given, ! == != && || ( ), format/contains/startsWith/
// endsWith. Evaluated like GitHub does (short-circuit, case-insensitive string comparison); anything else throws.
function parseExpr(src) {
  const TOK = /\s*(?:('(?:[^']|'')*')|(-?\d+(?:\.\d+)?)|(&&|\|\||==|!=|!|\(|\)|,)|([A-Za-z_][\w-]*(?:\.(?:[A-Za-z_][\w-]*|\*))*))/y;
  const toks = []; let pos = 0;
  while (src.slice(pos).trim() !== "") {
    TOK.lastIndex = pos;
    const m = TOK.exec(src);
    if (!m) throw new Error("cannot read the expression at: " + src.slice(pos).trim());
    pos = TOK.lastIndex;
    toks.push(m[1] !== undefined ? { lit: m[1].slice(1, -1).replace(/''/g, "'") } : m[2] !== undefined ? { lit: +m[2] } : m[3] !== undefined ? { op: m[3] } : { id: m[4] });
  }
  let i = 0;
  const isOp = (o) => toks[i] && toks[i].op === o;
  const expect = (o) => { if (!isOp(o)) throw new Error(`expected '${o}' in: ${src.trim()}`); i++; };
  const bin = (sub, ops) => () => { let l = sub(); while (ops.some(isOp)) { const op = toks[i++].op; l = { op, l, r: sub() }; } return l; };
  function primary() {
    const t = toks[i++];
    if (!t) throw new Error("the expression ends early: " + src.trim());
    if ("lit" in t) return { lit: t.lit };
    if (t.op === "(") { const e = or(); expect(")"); return e; }
    if (t.op === "!") return { op: "!", r: primary() };
    if (t.id === "true" || t.id === "false") return { lit: t.id === "true" };
    if (t.id === "null") return { lit: null };
    if (t.id && isOp("(")) {
      i++; const args = [];
      if (!isOp(")")) { args.push(or()); while (isOp(",")) { i++; args.push(or()); } }
      expect(")");
      return { call: t.id, args };
    }
    if (t.id) return { ctx: t.id };
    throw new Error(`unexpected '${t.op}' in: ${src.trim()}`);
  }
  const eq = bin(primary, ["==", "!="]), and = bin(eq, ["&&"]), or = bin(and, ["||"]);
  const ast = or();
  if (i !== toks.length) throw new Error("unexpected text in: " + src.trim());
  return ast;
}
const truthy = (v) => !(v === false || v === 0 || v === "" || v === null || Number.isNaN(v));
const asNum = (v) => (v === null ? 0 : typeof v === "boolean" ? +v : typeof v === "string" ? (v.trim() === "" ? 0 : Number(v)) : v);
const asStr = (v) => (v === null ? "" : String(v));
const looseEq = (a, b) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : typeof a === typeof b ? a === b : asNum(a) === asNum(b));
function evalAst(n, ctx) {
  if ("lit" in n) return n.lit;
  if (n.ctx) { if (!(n.ctx in ctx)) throw new Error("unsupported context value: " + n.ctx); return ctx[n.ctx]; }
  if (n.call) {
    const a = n.args.map((x) => evalAst(x, ctx)), f = n.call.toLowerCase();
    if (f === "format") return asStr(a[0]).replace(/\{\{|\}\}|\{(\d+)\}/g, (m, k) => (m === "{{" ? "{" : m === "}}" ? "}" : asStr(a[1 + +k])));
    if (f === "contains") return Array.isArray(a[0]) ? a[0].some((x) => looseEq(x, a[1])) : asStr(a[0]).toLowerCase().includes(asStr(a[1]).toLowerCase());
    if (f === "startswith") return asStr(a[0]).toLowerCase().startsWith(asStr(a[1]).toLowerCase());
    if (f === "endswith") return asStr(a[0]).toLowerCase().endsWith(asStr(a[1]).toLowerCase());
    throw new Error("unsupported function: " + n.call);
  }
  if (n.op === "!") return !truthy(evalAst(n.r, ctx));
  if (n.op === "&&") { const l = evalAst(n.l, ctx); return truthy(l) ? evalAst(n.r, ctx) : l; }
  if (n.op === "||") { const l = evalAst(n.l, ctx); return truthy(l) ? l : evalAst(n.r, ctx); }
  const l = evalAst(n.l, ctx), r = evalAst(n.r, ctx);
  return n.op === "==" ? looseEq(l, r) : !looseEq(l, r);
}
// A value that may hold ${{ }} parts (a job name), or a bare expression (an if:).
const evalTemplate = (s, ctx) => s.replace(/\$\{\{([\s\S]*?)\}\}/g, (_, e) => asStr(evalAst(parseExpr(e), ctx)));
const evalIf = (s, ctx) => { const m = s.trim().match(/^\$\{\{([\s\S]*)\}\}$/); return evalAst(parseExpr(m ? m[1] : s), ctx); };
const attempt = (fn) => { try { return { v: fn() }; } catch (e) { return { err: e.message }; } };

const ciYml = exists(`${WF}/ci.yml`) ? read(`${WF}/ci.yml`) : "";
const ciTop = yamlMap(ciYml.split("\n"));
const ciJobs = yamlKids(yamlGet(ciTop, "jobs"));

console.log("- the required gate (main-checks)");
const GATE = "main-checks";
const gate = yamlGet(ciJobs, GATE);
ok(!!gate, `ci.yml has the gate job '${GATE}'`);
const gateProps = yamlKids(gate);
const gateName = yamlText(yamlGet(gateProps, "name")) || GATE;   // a job without a name reports its id
// Every kind of run that could put a check on a pull request's head commit.
const RUNS = [["pull_request", "main"], ["pull_request", "claude/members"], ["pull_request", "staging"], ["pull_request_target", "main"],
  ["push", ""], ["workflow_dispatch", ""], ["schedule", ""], ["merge_group", ""], ["workflow_call", ""], ["repository_dispatch", ""]];
const names = RUNS.map(([ev, base]) => ({ ev, base, ...attempt(() => evalTemplate(gateName, { "github.event_name": ev, "github.base_ref": base })) }));
const named = (ev, base) => names.find((n) => n.ev === ev && n.base === base);
const prMain = named("pull_request", "main");
ok(prMain.v === GATE, `a pull_request run into main reports the gate as '${GATE}', the check the main ruleset requires (got ${prMain.err ? "an error: " + prMain.err : "'" + prMain.v + "'"})`);
names.filter((n) => n !== prMain).forEach((n) => {
  const run = `a ${n.ev} run` + (n.base ? ` into ${n.base}` : "");
  ok(!n.err && n.v.trim() !== "" && n.v.trim().toLowerCase() !== GATE,
    `${run} reports the gate under another name, so it cannot stand in for the pull_request run (got ${n.err ? "an error: " + n.err : "'" + n.v + "'"})`);
});
const gateIf = yamlText(yamlGet(gateProps, "if")) || "";
ok(/^(\$\{\{\s*)?always\(\)(\s*\}\})?$/.test(gateIf.trim()), `the gate runs always, even when a job failed or was cancelled (if: ${gateIf || "missing"})`);
const others = ciJobs.map((j) => j.key).filter((k) => k && k !== GATE);
const needs = yamlList(yamlGet(gateProps, "needs")) || [];
ok(others.length > 0 && others.every((k) => needs.includes(k)), `the gate needs every other ci.yml job (${others.join(", ")}; needs: ${needs.join(", ") || "none"})`);
const gateBody = gate ? stripComments(gate.body.join("\n")) : "";
ok(/!\s*contains\(\s*needs\.\*\.result\s*,\s*'failure'\s*\)/.test(gateBody) && /!\s*contains\(\s*needs\.\*\.result\s*,\s*'cancelled'\s*\)/.test(gateBody),
  "the gate fails when a needed job failed or was cancelled (!contains(needs.*.result, 'failure') and 'cancelled')");
const behind = yamlGet(ciJobs, "behind-main");
const behindRuns = behind ? attempt(() => truthy(evalIf(yamlText(yamlGet(yamlKids(behind), "if")) || "true", { "github.event_name": "pull_request", "github.base_ref": "main" }))) : { err: "no behind-main job" };
ok(behindRuns.v === true, `behind-main runs on every pull_request into main, so the required '${GATE}' always includes it` + (behindRuns.err ? ` (${behindRuns.err})` : ""));
wfFiles.filter((f) => /\.ya?ml$/.test(f)).forEach((f) => {
  const jobs = yamlKids(yamlGet(yamlMap(read(`${WF}/${f}`).split("\n")), "jobs"));
  const clash = jobs.filter((j) => !(f === "ci.yml" && j.key === GATE)).filter((j) => j.key === GATE || /main-checks/i.test(yamlText(yamlGet(yamlKids(j), "name")) || ""));
  ok(clash.length === 0, `${WF}/${f}: no other job is called ${GATE}` + (clash.length ? ` (${clash.map((j) => j.key).join(", ")})` : ""));
});

console.log("- pull_request triggers");
const onEntry = ciTop.find((e) => e.key === "on" || e.key === "true");
const prTrigger = yamlGet(yamlKids(onEntry), "pull_request");
const types = yamlList(yamlGet(yamlKids(prTrigger), "types")) || [];
ok(!!prTrigger, "ci.yml runs on pull_request");
["opened", "synchronize", "reopened", "labeled"].forEach((t) => ok(types.includes(t), `ci.yml's pull_request trigger includes type '${t}'` + (t === "labeled" ? " (adding the 'launch' label starts a run)" : "") + ` (types: ${types.join(", ") || "the default"})`));

console.log("- Postgres-required switch");
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".cache") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}
const testsFiles = walk(path.join(ROOT, "tests"), []);
let lines = 0;
testsFiles.filter((f) => f !== SELF && /\.(js|mjs|cjs|sh|sql)$/.test(f)).forEach((f) => {
  read(f).split("\n").forEach((l, i) => {
    if (!/REQUIRE_DB/.test(l)) return;
    lines++;
    ok(/REQUIRE_PG/.test(l), `${f}:${i + 1} accepts REQUIRE_PG wherever it reads REQUIRE_DB`);
  });
});
ok(lines > 0, `the DB harnesses accept REQUIRE_DB as well as REQUIRE_PG (${lines} lines)`);

// The guard: if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); }
// (the three variables in any order).
const V = "process\\.env\\.(CI|REQUIRE_PG|REQUIRE_DB)";
const GUARD = new RegExp(`if\\s*\\(\\s*${V}\\s*\\|\\|\\s*${V}\\s*\\|\\|\\s*${V}\\s*\\)\\s*\\{\\s*console\\.(?:log|error)\\(\\s*(["'\`])FAIL: Postgres required\\4\\s*\\)\\s*;?\\s*process\\.exit\\(\\s*1\\s*\\)\\s*;?\\s*\\}`, "g");
const guards = (text) => [...text.matchAll(GUARD)].filter((m) => new Set([m[1], m[2], m[3]]).size === 3);
const dbHarnesses = [...new Set([...nodeRuns(stripComments(pkg.scripts["test:db"] || "")), ...(exists("tests/ci/db.sh") ? nodeRuns(stripComments(read("tests/ci/db.sh"))) : [])])]
  .filter((f) => /\.(test\.js|test\.mjs)$/.test(f));
ok(dbHarnesses.length > 0, `package.json "test:db" runs the DB harnesses (${dbHarnesses.length})`);
dbHarnesses.forEach((f) => ok(exists(f) && guards(read(f)).length > 0,
  `${f} (run by test:db) keeps the Postgres-required guard (exit 1 when CI, REQUIRE_PG or REQUIRE_DB is set and Postgres is missing)`));
// Every SKIP exit under tests/ comes right after the guard, so it can never pass silently in CI.
const SKIP = /\b(?:console\.(?:log|error|warn|info)|process\.std(?:out|err)\.write)\(\s*["'`]SKIP\b/g;
let skips = 0;
testsFiles.filter((f) => f !== SELF && /\.(js|mjs|cjs)$/.test(f)).forEach((f) => {
  const text = read(f);
  for (const m of text.matchAll(SKIP)) {
    skips++;
    const before = text.slice(0, m.index).trimEnd();
    const g = guards(before).pop();
    ok(!!g && g.index + g[0].length === before.length, `${f}:${text.slice(0, m.index).split("\n").length} prints SKIP only after the Postgres-required guard`);
  }
});
ok(skips > 0, `the DB harnesses' SKIP exits were found (${skips})`);

console.log("- ports and BASE (C20)");
const SUITES = testsFiles.filter((f) => /\.browser\.js$/.test(f) || f === "tests/habits/browser.test.js").sort();
ok(SUITES.length > 0, `browser suites found (${SUITES.length})`);
// A suite's code: the suite and every tests/ module it loads with a relative require or import.
function closure(f, seen = new Set()) {
  if (seen.has(f) || !exists(f)) return seen;
  seen.add(f);
  for (const m of read(f).matchAll(/(?:require\(\s*|import\(\s*|\bfrom\s+)(["'`])(\.{1,2}\/[^"'`]+)\1/g)) {
    let dep = path.relative(ROOT, path.resolve(path.dirname(path.join(ROOT, f)), m[2])).split(path.sep).join("/");
    if (!/\.(js|mjs|cjs|json)$/.test(dep)) dep = [dep + ".js", dep + "/index.js"].find(exists) || dep;
    if (dep.startsWith("tests/") && /\.(js|mjs|cjs)$/.test(dep)) closure(dep, seen);
  }
  return seen;
}
const codeLines = (f) => read(f).split("\n").map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => !/^\s*(\/\/|\/\*|\*)/.test(l));
const HOSTPORT = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+/;
const FALLBACK = /process\.env\.(?:BASE|PORT)\s*\|\|\s*(["'`])(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+[^"'`]*\1/g;
const scanned = new Set();
SUITES.forEach((suite) => {
  const files = [...closure(suite)];
  // A suite that serves the repo to the browser itself, answering every request with Playwright routing (ctx.route("**/*",
  // ...) and r.fulfill({ path })), contacts no server at all, so it has no port to share with another suite and BASE does
  // not apply to it (main's page-trips, steppers and answers suites, which load the pages under the live address).
  const selfServed = files.some((f) => /\.route\(\s*["'`]\*\*\/\*["'`]/.test(read(f)) && /\.fulfill\(\s*\{\s*path:/.test(read(f)));
  ok(selfServed || files.some((f) => /process\.env\.BASE\b/.test(read(f))), `${suite} reads BASE (directly or through the module that serves it), or serves the repo itself through Playwright routing`);
  files.filter((f) => !scanned.has(f)).forEach((f) => {
    scanned.add(f);
    const bad = codeLines(f).filter(({ l }) => HOSTPORT.test(l.replace(FALLBACK, "")) || /\.listen\(\s*[1-9]/.test(l) || /\bhttp\.server\b/.test(l));
    ok(bad.length === 0, `${f} hard-codes no port and starts no server (a localhost port only as the BASE or PORT fallback)` + bad.map(({ l, n }) => `\n         ${f}:${n}: ${l.trim().slice(0, 140)}`).join(""));
  });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
