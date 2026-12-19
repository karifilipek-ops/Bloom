// One host rule, many copies: every place that decides "is this a public host?" must agree.
//   node tests/hosts.test.js
// The canonical public set is {bodymath.io, www.bodymath.io, trainbloom-calculators.vercel.app}. Production Supabase
// is used only there. The only extra hosts allowed anywhere are the legacy redirect hosts {trainbloom.com,
// www.trainbloom.com}, and only in habits/demo/index.html and api/_lib/habits.mjs. The only narrower rule allowed is
// auth.js ONE_TAP_HOST (exactly bodymath.io and www.bodymath.io), and only while it exists.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const PUBLIC = ["bodymath.io", "www.bodymath.io", "trainbloom-calculators.vercel.app"];
const LEGACY = ["trainbloom.com", "www.trainbloom.com"];
const REJECT = ["localhost", "127.0.0.1", "trainbloom-calculators-git-x-bloom-f5b2.vercel.app",
  "trainbloom-calculators-abc123-bloom-f5b2.vercel.app", "staging.bodymath.io", "evilbodymath.io", "bodymath.io.evil.com",
  "evil.trainbloom.com", "trainbloom.com.evil.com"];

// Every regex literal or Set(...) in a file that mentions bodymath or trainbloom, with its line number.
function rules(file) {
  const src = read(file), out = [];
  const lines = src.split("\n");
  lines.forEach((line, i) => {
    const re = /\/((?:\\.|\[[^\]]*\]|[^\/\\\n])+)\/([gimsuy]*)/g;
    let m;
    while ((m = re.exec(line))) {
      if (!/bodymath|trainbloom/.test(m[1])) continue;
      // skip things that are paths or URLs, not patterns (a regex has anchors or escapes)
      if (!/[\^$\\(|]/.test(m[1])) continue;
      const rx = new RegExp(m[1], m[2]);
      out.push({ file, line: i + 1, kind: "regex", test: (h) => rx.test(h), src: m[0], text: line });
    }
    const sm = line.match(/new Set\(\[([^\]]*)\]\)/);
    if (sm && /bodymath|trainbloom/.test(sm[1])) {
      const set = new Set([...sm[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
      out.push({ file, line: i + 1, kind: "set", test: (h) => set.has(h), src: sm[0], text: line });
    }
  });
  return out;
}

// The named rules: [file, how to recognise the line, extra hosts allowed]
const NAMED = [
  ["assets/js/layout.js", /window\.BM_PUBLIC_HOST\s*=/, []],
  ["assets/js/auth.js", /var LIVE_HOST\s*=/, []],
  ["assets/js/members.js", /if \(on === undefined\) on = !/, []],
  ["habits/demo/index.html", /var live = /, LEGACY],
  ["api/_lib/habits.mjs", /const PRODUCTION_HOSTS = new Set/, LEGACY],
];

console.log("every host rule is a named one, and they agree");
const files = ["assets/js/layout.js", "assets/js/auth.js", "assets/js/members.js", "habits/demo/index.html", "api/_lib/habits.mjs"];
const all = files.flatMap(rules);
const authSrc = read("assets/js/auth.js");
const hasOneTap = /\bONE_TAP_HOST\b/.test(authSrc);
for (const r of all) {
  const named = NAMED.find(([f, re]) => f === r.file && re.test(r.text));
  const oneTap = r.file === "assets/js/auth.js" && /ONE_TAP_HOST\s*=/.test(r.text);
  if (oneTap) {
    ok(PUBLIC.slice(0, 2).every((h) => r.test(h)), `${r.file}:${r.line} ONE_TAP_HOST accepts bodymath.io and www.bodymath.io`);
    ok(![PUBLIC[2], ...LEGACY, ...REJECT].some((h) => r.test(h)), `${r.file}:${r.line} ONE_TAP_HOST rejects the alias and every other host`);
    continue;
  }
  ok(!!named, `${r.file}:${r.line} is a named rule (${r.src.slice(0, 60)})`);
  if (!named) continue;
  const extra = named[2];
  ok(PUBLIC.every((h) => r.test(h)), `${r.file}:${r.line} accepts every public host`);
  const bad = REJECT.filter((h) => r.test(h));
  ok(bad.length === 0, `${r.file}:${r.line} rejects previews, localhost and look-alikes` + (bad.length ? " (accepted " + bad.join(", ") + ")" : ""));
  const legacy = LEGACY.filter((h) => r.test(h));
  ok(legacy.every((h) => extra.includes(h)), `${r.file}:${r.line} accepts no legacy host unless allowed here` + (legacy.length ? " (" + legacy.join(", ") + ")" : ""));
}
for (const [f, re] of NAMED) ok(all.some((r) => r.file === f && re.test(r.text)), `${f} has its named rule`);
if (!hasOneTap) console.log("  ONE_TAP_HOST absent (P1)");
const authRules = all.filter((r) => r.file === "assets/js/auth.js");
ok(authRules.length === (hasOneTap ? 2 : 1), `auth.js has exactly ${hasOneTap ? "LIVE_HOST and ONE_TAP_HOST" : "one host rule, LIVE_HOST"} (found ${authRules.length})`);

console.log("no URL override is left");
// Every tracked file outside tests/, whatever its type (code, docs, workflows, data): the same files as
// git grep -n "accounts=1\|bm\.accounts" -- ':!tests/**'
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0")
  .filter((f) => f && !f.startsWith("tests/"));
ok(tracked.some((f) => f.endsWith(".md")) && tracked.some((f) => f.endsWith(".js")), `reads every tracked file outside tests/, docs included (${tracked.length} files)`);
const withOverride = [], keyUses = [];
for (const f of tracked) read(f).split("\n").forEach((l, i) => {
  if (l.includes("accounts=1")) withOverride.push(f + ":" + (i + 1));
  if (l.includes("bm.accounts")) keyUses.push(f + ":" + (i + 1) + " " + l.trim());
});
ok(withOverride.length === 0, "no tracked file outside tests/ mentions accounts=1" + (withOverride.length ? " (" + withOverride.join(", ") + ")" : ""));
ok(keyUses.length === 1 && /^assets\/js\/layout\.js:/.test(keyUses[0]) && /removeItem\("bm\.accounts"\)/.test(keyUses[0]),
  "the only bm.accounts line outside tests/ is layout.js removing it" + (keyUses.length !== 1 ? " (" + keyUses.join(" | ") + ")" : ""));

console.log("the README describes the old alias the way vercel.json treats it");
const r0 = (JSON.parse(read("vercel.json")).redirects || [])[0] || {};
ok(r0.source === "/:path(.*)" && r0.destination === "https://www.bodymath.io/:path" && r0.permanent === true &&
  JSON.stringify(r0.has) === JSON.stringify([{ type: "host", value: PUBLIC[2] }]), "vercel.json's first redirect sends the alias to www.bodymath.io (permanent, 308)");
const aliasLines = read("README.md").split("\n").map((l, i) => ({ l, n: i + 1 })).filter((x) => x.l.includes(PUBLIC[2]));
const stale = aliasLines.filter((x) => !(/permanently redirects \(308\)/.test(x.l) && x.l.includes("https://www.bodymath.io")));
ok(aliasLines.length > 0 && stale.length === 0, "every README.md line naming the alias says it permanently redirects (308) to https://www.bodymath.io" +
  (stale.length ? " (README.md:" + stale.map((x) => x.n).join(", ") + ")" : aliasLines.length ? "" : " (no README line names it)"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
