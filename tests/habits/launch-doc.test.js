// The Habits rollout is written down in an order that can be run (H7): the 'Habits rollout' section of
// docs/launch-runbook.md (the one runbook; docs/habits-launch.md never exists). Also README's Habits suites table (H12).
//   node tests/habits/launch-doc.test.js
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const file = path.join(ROOT, "docs/launch-runbook.md");
const doc = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
ok(!!doc, "docs/launch-runbook.md exists");
ok(!fs.existsSync(path.join(ROOT, "docs/habits-launch.md")), "there is no docs/habits-launch.md (the runbook is the only one)");
ok(/^\/?docs\/?$/m.test(fs.readFileSync(path.join(ROOT, ".vercelignore"), "utf8")), "docs/ is kept out of deploys (.vercelignore)");

const start = doc.search(/^## Habits rollout\s*$/m);
ok(start >= 0, "the runbook has a '## Habits rollout' section");
const rest = start >= 0 ? doc.slice(start + 1) : "";
const end = rest.search(/^## /m);
const sec = start >= 0 ? doc.slice(start, end >= 0 ? start + 1 + end : undefined) : "";

// the numbered steps, in order: "N. **Title.** ..." up to the next step or sub-heading
const steps = [];
sec.replace(/^(\d+)\. ([\s\S]*?)(?=^\d+\. |^### |(?![\s\S]))/gm, (all, n, body) => { steps.push({ n: +n, body }); return all; });
ok(steps.length >= 8 && steps.every((s, i) => s.n === i + 1), "numbered steps 1.." + steps.length + " with no gaps");
const at = (re) => steps.findIndex((s) => re.test(s.body));
const order = [
  ["the staging marker and setup-all", /setup-all\.sql/],
  ["enable pg_cron on production", /pg_cron/],
  ["the production migrations", /supabase db push/],
  ["the production environment (HABITS_MODE=live)", /HABITS_MODE=live/],
  ["the launch deploy", /launch deploy/i],
  ["/api/health", /\/api\/health/],
  ["mode='testers'", /mode='testers'/],
  ["privacy sign-off", /sign-off/i],
  ["mode='everyone'", /mode='everyone'/],
];
const idx = order.map(([name, re]) => [name, at(re)]);
ok(idx.every(([, i]) => i >= 0), "every stage is a step: " + idx.map(([n, i]) => n + "=" + (i + 1)).join(", "));
ok(idx.every(([, i], k) => k === 0 || i >= idx[k - 1][1]), "the stages come in the rollout order");
const mig = at(/supabase db push/);
{
  // the marker order is Phase 3's: L7.6 marker bootstrap first, L7.5 db push, then L7.6b ops_cron_enable.sql
  const b = mig >= 0 ? steps[mig].body : "";
  const i6 = b.indexOf("[L7.6]"), i5 = b.indexOf("[L7.5]"), i6b = b.indexOf("[L7.6b]"), push = b.indexOf("supabase db push");
  ok(/Phase 3/.test(b) && i6 >= 0 && i5 > i6 && push > i6 && i6b > i5 && /ops_cron_enable\.sql/.test(b.slice(i5)) && /marker bootstrap FIRST/.test(b),
    "the migrations step follows Phase 3's order: the marker bootstrap first (L7.6), then supabase db push (L7.5), then ops_cron_enable.sql (L7.6b)");
}
ok(steps.slice(0, mig).every((s) => !/values \(true,'production'\)/.test(s.body)), "no production marker before the migrations");
{
  // the migrations step names every Habits file in supabase/migrations (the production list)
  const files = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => /_habits(_[a-z_]+)?\.sql$/.test(f)).sort();
  const b = mig >= 0 ? steps[mig].body.replace(/\s+/g, " ") : "", missing = files.filter((f) => !b.includes(f) &&
    !(f > files[0] && f <= "20261220000900_habits_ops.sql" && b.includes(files[0] + " through 20261220000900_habits_ops.sql")));
  ok(files.length >= 6 && !missing.length, "the migrations step names every Habits migration (" + files.length + " files" + (missing.length ? "; missing " + missing.join(", ") : "") + ")");
}
const launch = at(/launch deploy/i), testers = at(/mode='testers'/), everyone = at(/mode='everyone'/);
ok(launch >= 0 && testers > launch, "the launch deploy comes before mode='testers'");
ok(launch >= 0 && /mode still `off`|mode is still 'off'|still `off`/.test(steps[launch].body), "the launch deploy ships while the database mode is still off");
for (const [name, i] of [["launch deploy", launch], ["testers", testers]]) {
  const b = i >= 0 ? steps[i].body : "";
  ok(/signed out/i.test(b) && /signed in/i.test(b), "the " + name + " checks name both signed-out and signed-in checks");
}
ok(launch >= 0 && /tests\/merge-guard\.test\.js/.test(steps[launch].body) && /LAUNCHED/.test(steps[launch].body) && /tests\/habits\/vercel-config\.test\.js/.test(steps[launch].body) && /same deploy PR/.test(steps[launch].body),
  "the launch deploy changes tests/merge-guard.test.js's expected /habits rules and flips LAUNCHED in tests/habits/vercel-config.test.js in the same deploy PR");
ok(launch >= 0 && /Habits isn.t available right now\./.test(steps[launch].body) && /\/habits\/demo\/ redirects to \/habits\//.test(steps[launch].body), "launch-deploy pass: 'Habits isn’t available right now.' and the demo redirect");
ok(testers >= 0 && /Habits is open to a small group of testers right now\./.test(steps[testers].body) && /Habits isn.t on for this account yet/.test(steps[testers].body), "testers pass: the signed-out and non-tester copy");
ok(everyone === steps.length - 1 && /no deploy/i.test(steps[everyone].body), "mode='everyone' is the last step and says no deploy");

{
  // staging answers 503 on /api/health until setup-all.sql is re-run (S9a): written down so it isn't read as a failure
  const stg = steps.findIndex((x) => /setup-all\.sql/.test(x.body));
  ok(stg >= 0 && /staging health check \(`GET` on staging's `api\/health`\) answers 503/.test(steps[stg].body) && /habit_ops_status\(\)/.test(steps[stg].body) && /not a failure/.test(steps[stg].body),
    "the staging setup step says staging /api/health answers 503 (habit_ops_status missing) until setup-all.sql runs, and that it isn't a failure");
  const readme = fs.readFileSync(path.join(ROOT, "supabase/staging/README.md"), "utf8");
  ok(/S9a/.test(readme) && /`GET \/api\/health` answers \*\*503\*\*/.test(readme) && /habit_ops_status\(\)/.test(readme) && /not a failure/.test(readme),
    "supabase/staging/README.md says the same (503 until Tony re-runs setup-all.sql, S9a)");
  const ops = fs.readFileSync(path.join(ROOT, "docs/ops.md"), "utf8");
  ok(/S9a\), staging `GET \/api\/health` answers 503/.test(ops) && /not a failure/.test(ops), "docs/ops.md's staging line says the same");
}

console.log("names");
ok(/\/api\/health/.test(sec) && /OPS_HEALTH_SECRET/.test(sec), "names /api/health and OPS_HEALTH_SECRET");
ok(!new RegExp("HABITS_HEALTH_SECRET|bm_" + "environment|/api/habits/health").test(sec), "never HABITS_HEALTH_SECRET, the old public marker table or /api/habits/health");
ok(/SUPABASE_URL/.test(sec) && /SUPABASE_SECRET_KEY/.test(sec), "the production credentials use the shared SUPABASE_* names");
ok(/### Kill switch/.test(sec) && /update habit_config set mode='off'/.test(sec) && /5 minutes/.test(sec) && /new tab/.test(sec), "the kill switch: mode='off', the 5-minute bound, a new tab");

console.log("README");
{
  // README's 'Habits suites' table: the habits shard row names exactly the suites tests/run-browser.js runs in that shard
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const rowLine = (readme.match(/^\| `habits` shard[^\n]*$/m) || [""])[0];
  const shard = JSON.parse(require("child_process").execFileSync(process.execPath, [path.join(ROOT, "tests/run-browser.js"), "--list"], { encoding: "utf8" })).habits || [];
  const named = [...rowLine.matchAll(/`([\w.-]+\.(?:browser|test)\.js)`/g)].map((m) => "tests/habits/" + m[1]).sort();
  ok(shard.length >= 4 && JSON.stringify(named) === JSON.stringify([...shard].sort()) && !/joins this shard/.test(rowLine),
    "README's habits shard row names exactly the shard's suites: " + named.map((f) => f.replace(/^.*\//, "")).join(", ") + (JSON.stringify(named) === JSON.stringify([...shard].sort()) ? "" : " (the shard: " + shard.join(", ") + ")"));
}

{
  // H5: README says push is built but off, and exactly how to turn it on (Vercel, SQL, the runbook step, Track B)
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const h = readme.search(/^## Habits\s*$/m), after = h >= 0 ? readme.slice(h + 1) : "", e = after.search(/^## /m);
  const habits = h >= 0 ? readme.slice(h, e >= 0 ? h + 1 + e : undefined) : "";
  const p = habits.search(/^### Push reminders: built but off\s*$/m), pa = p >= 0 ? habits.slice(p + 1) : "", pe = pa.search(/^### /m);
  const push = p >= 0 ? habits.slice(p, pe >= 0 ? p + 1 + pe : undefined).replace(/\s+/g, " ") : "";
  ok(/built but off/.test(push), "README's Habits section has '### Push reminders: built but off' and says push is built but off");
  ok(/`HABITS_PUSH_ENABLED=1`/.test(push) && /Vercel Production/.test(push), "README: enabling push sets HABITS_PUSH_ENABLED=1 in Vercel Production");
  ok(/`update habit_config set push_enabled = true;`/.test(push) && /habit_config\.push_enabled=true/.test(push), "README: enabling push runs update habit_config set push_enabled = true (habit_config.push_enabled=true)");
  ok(/Track B/.test(push) && /docs\/launch-runbook\.md/.test(push) && /\*\*\[L9\]\*\*/.test(push) && /\[L9\][^\n]*Track B only/.test(doc),
    "README: enabling push names the Track B steps and the runbook's [L9] step (which the runbook marks Track B only)");
  // LOW-4: pushReady reads only the Vercel variables (cfg().pushEnabled and the VAPID keys), so the Pass line also
  // needs the database switch: habit_ops_status() reports habit_config.push_enabled as push_enabled
  const env = fs.readFileSync(path.join(ROOT, "api/habits/env.mjs"), "utf8"), ops = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261220000900_habits_ops.sql"), "utf8");
  const pass = (/^Pass: [\s\S]*?(?=\n\n|(?![\s\S]))/m.exec(habits.slice(Math.max(0, p))) || [""])[0].replace(/\s+/g, " ");
  ok(/const pushReady = c\.pushEnabled && !missing\(c, \[/.test(env) && !/habit_config|rpc\(/.test(env) && /'push_enabled', coalesce\(c\.push_enabled, false\)/.test(ops),
    "pushReady in api/habits/env.mjs reads only Vercel variables; habit_ops_status() reports push_enabled from habit_config");
  ok(/`pushReady: true`/.test(pass) && /`select habit_ops_status\(\)->'push_enabled';` returns `true`/.test(pass) && /admin\.sql/.test(pass) && /reminders on/.test(pass),
    "README's push Pass line needs both pushReady: true and habit_ops_status() showing push_enabled true (admin.sql's 'reminders on' on staging)");
}

{
  // H7 / A15: PRODUCT.md and README describe Habits as it is now (built, gated by the database's mode, push off, no
  // analytics), and never as launched before it is
  const product = fs.readFileSync(path.join(ROOT, "PRODUCT.md"), "utf8"), readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const caps = (product.split(/^## Capabilities and Constraints\s*$/m)[1] || "").split(/^## /m)[0];
  const commitments = (caps.split(/^\*\*Privacy commitments\*\*.*$/m)[1] || "").split(/^\*\*/m)[0];
  ok(/\*\*Built, rolled out by its mode: Habits\*\*/.test(caps) && /Bodymath Habits/.test(caps) && /habit_config\.mode/.test(caps) && /built but off/.test(caps),
    "PRODUCT.md's capabilities list Habits (Bodymath Habits), rolled out by habit_config.mode, with push built but off");
  ok(/^- Habit names and check-ins never go to analytics/m.test(commitments), "PRODUCT.md's privacy commitments: 'Habit names and check-ins never go to analytics'");
  const h = readme.search(/^## Habits\s*$/m), intro = h >= 0 ? readme.slice(h).split(/^### /m)[0] : "";
  ok(/Bodymath Habits/.test(intro) && /habit_config\.mode/.test(intro) && /Habit names and check-ins never go to analytics/.test(intro) && /Habits rollout/.test(intro),
    "README's Habits section: Bodymath Habits, gated by habit_config.mode, the rollout section, and no analytics for habit names and check-ins");
  const LAUNCHED = /\bHabits\b[^.\n]*\b(launched|is live|are live|now live)\b/i;
  const hs = h >= 0 ? readme.slice(h + 1) : "", he = hs.search(/^## /m), section = h >= 0 ? readme.slice(h, he >= 0 ? h + 1 + he : undefined) : "";
  const said = LAUNCHED.exec(product + "\n" + section);
  ok(!said, "neither PRODUCT.md nor README's Habits section calls Habits launched, live or now live" + (said ? " (says: " + said[0] + ")" : ""));
  // the pattern itself catches the ways of saying it (so a quiet regex can't pass by matching nothing)
  ok(["Habits launched in December.", "Bodymath Habits is live.", "Habits are live for members.", "Habits, now live for everyone"].every((t) => LAUNCHED.test(t))
    && !["Habits rollout: the launch deploy ships with mode still off.", "only `HABITS_MODE=live` serves Habits there"].some((t) => LAUNCHED.test(t)),
    "the not-launched pattern catches 'launched', 'is live', 'are live' and 'now live' after Habits, and not the launch deploy or HABITS_MODE=live");
}

{
  // H7: README says where Habits sits on the home page (the "My tools" card, D44) and how a future grid tile must work
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const h = readme.search(/^## Habits\s*$/m), intro = (h >= 0 ? readme.slice(h).split(/^### /m)[0] : "").replace(/\s+/g, " ");
  ok(/Habits' member-directory card is the "My tools" card on the home page \(D44\)\./.test(intro)
    && /A future home-page grid tile for Habits must use the shared Option A trip in `assets\/js\/handoff\.js`, following the Supplement Research Index \(SRI\) pattern, which needs an `\/habits\/` arrival design approved by Tony\./.test(intro),
    "README's Habits section: the member-directory card is the home page's \"My tools\" card (D44), and a future grid tile must use handoff.js's Option A trip (the SRI pattern) with an approved /habits/ arrival design");
  const handoff = fs.readFileSync(path.join(ROOT, "assets/js/handoff.js"), "utf8"), members = fs.readFileSync(path.join(ROOT, "assets/js/members.js"), "utf8");
  ok(/"Option A"/.test(handoff) && /Supplement Research Index/.test(handoff) && /<h2 class="mb-k">My tools<\/h2>/.test(members),
    "handoff.js has the Option A trip with the Supplement Research Index, and members.js draws the home page's \"My tools\" card");
}

{
  // LOW-3: what the docs say Habits is today, read from the code itself
  const access = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261220000500_habits_access.sql"), "utf8");
  ok(/^\s*mode\s+text not null default 'off'/m.test(access) && /insert into public\.habit_config \(id\) values \(true\) on conflict \(id\) do nothing;/.test(access),
    "habit_config.mode defaults to 'off' in 20261220000500_habits_access.sql, and the row is inserted with that default");
  const layout = fs.readFileSync(path.join(ROOT, "assets/js/layout.js"), "utf8");
  const na = /var NO_ANALYTICS = \/(.+?)\/\.test\(location\.pathname\);/.exec(layout);
  const naRe = na ? new RegExp(na[1].replace(/\\\//g, "/")) : null;
  ok(!!naRe && ["/habits", "/habits/", "/habits/progress/"].every((p) => naRe.test(p)) && /if \(NO_ANALYTICS\b/.test(layout),
    "layout.js's NO_ANALYTICS covers /habits/ and turns analytics off there");
  const lib = fs.readFileSync(path.join(ROOT, "api/_lib/habits.mjs"), "utf8");
  ok(/pushEnabled: e\.HABITS_PUSH_ENABLED === "1"/.test(lib), "api/_lib/habits.mjs turns push on only when HABITS_PUSH_ENABLED === \"1\"");
  // every header block under /habits gets noindex: from its own headers or from a /habits block that also matches it
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const toRe = (src) => new RegExp("^" + src.replace(/[.+?^${}|[\]\\]/g, "\\$&").replace(/\\\(\.\*\)/g, "(.*)").replace(/\(\\\.\*\)/g, "(.*)") + "$");
  const blocks = (vercel.headers || []).filter((b) => /^\/habits(\/|$)/.test(b.source));
  const noindex = (b) => (b.headers || []).some((x) => /^x-robots-tag$/i.test(x.key) && /\bnoindex\b/.test(x.value));
  const bare = blocks.filter((b) => !blocks.some((o) => noindex(o) && toRe(o.source).test(b.source)));
  ok(blocks.length >= 2 && blocks.some((b) => b.source === "/habits" && noindex(b)) && blocks.some((b) => b.source === "/habits/(.*)" && noindex(b)) && !bare.length,
    "every /habits header block in vercel.json is noindex (" + blocks.map((b) => b.source).join(", ") + (bare.length ? "; without: " + bare.map((b) => b.source).join(", ") : "") + ")");
}

{
  // MED-2 (H5/H7): README's account of the API on the public hosts matches api/_lib/habits.mjs and api/habits/*.mjs:
  // HABITS_MODE=off is 404 everywhere; unset means staging, where env answers 200 {enabled:false, reason:"host"} on a
  // public host and device, test and dispatch answer 404; only live serves bodymath.io and www.bodymath.io
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const h = readme.search(/^## Habits\s*$/m), intro = (h >= 0 ? readme.slice(h).split(/^### /m)[0] : "").replace(/\s+/g, " ");
  const lib = fs.readFileSync(path.join(ROOT, "api/_lib/habits.mjs"), "utf8"), api = (f) => fs.readFileSync(path.join(ROOT, "api/habits", f), "utf8");
  const env = api("env.mjs");
  const code = {
    "unset HABITS_MODE means staging": /if \(!m\) return "staging";/.test(lib),
    "staging never answers on a public host": /c\.mode === "staging"\) return !PRODUCTION_HOSTS\.has\(host\)/.test(lib) && /"bodymath\.io", "www\.bodymath\.io"/.test(lib),
    "live answers only on bodymath.io and www.bodymath.io": /c\.mode === "live"\) return LIVE_HOSTS\.has\(host\)/.test(lib) && /h === "bodymath\.io" \|\| h === "www\.bodymath\.io"/.test(lib),
    "env: off is 404": /if \(c\.mode === "off"\) return json\(404/.test(env),
    "env: another host is 200 {enabled:false, reason:\"host\"}": /if \(!hostAllowed\(request, c\)\) return script\(\{ enabled: false, reason: "host" \}\)/.test(env) && /status: 200/.test(env),
  };
  for (const f of ["device.mjs", "test.mjs", "dispatch.mjs"]) code[f + ": another host is 404"] = /if \(!hostAllowed\(request, c\)\) return json\(404/.test(api(f));
  const bad = Object.entries(code).filter(([, v]) => !v).map(([k]) => k);
  ok(!bad.length, "the code still behaves as README says (" + (bad.length ? "changed: " + bad.join("; ") : Object.keys(code).join("; ")) + ")");
  ok(/with `HABITS_MODE=off` every `\/api\/habits\/\*` request answers 404/.test(intro)
    && /with it unset \(which means `staging`\), `\/api\/habits\/env` answers 200 with `\{enabled: false, reason: "host"\}`/.test(intro)
    && /`\/api\/habits\/device`, `\/api\/habits\/test` and `\/api\/habits\/dispatch` answer 404/.test(intro)
    && /only `HABITS_MODE=live` serves Habits there \(on bodymath\.io and www\.bodymath\.io\)/.test(intro)
    && !/answers 404 unless `HABITS_MODE=live`/.test(intro),
    "README's Habits section says what the API answers on the public hosts for HABITS_MODE off, unset (staging) and live");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
