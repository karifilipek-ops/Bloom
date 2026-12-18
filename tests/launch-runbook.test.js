// docs/launch-runbook.md, the only launch runbook: its structure is what makes it usable on launch day.
// Checks: phases 0 to 9 in order; every numbered step in a phase carries a checklist ID, an owner and a Pass: check;
// the steps that were missing from earlier drafts are there and in the right order (backup tool prerequisite, project
// count, public-schema-only rehearsal restore with its psql check, marker bootstrap before the migrations, the ops cron
// step, PHOTOS_LIVE right before the merge, the ruleset switch after it); the rollback plan has explicit triggers; the
// CSP promotion uses 14 days and the ops query; the environment table names every variable; the rehearsal results
// table exists; the reserved sections exist, including the exact heading '## Habits rollout' that
// tests/habits/launch-doc.test.js reads. Run: node tests/launch-runbook.test.js
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const FILE = "docs/launch-runbook.md";
let doc = "";
try { doc = fs.readFileSync(path.join(ROOT, FILE), "utf8"); } catch (e) { report(false, FILE + " exists"); console.log(`\n${pass} passed, ${fail} failed`); process.exit(1); }
report(true, FILE + " exists");
const lines = doc.split("\n");

// docs/ is never deployed.
const ignore = fs.readFileSync(path.join(ROOT, ".vercelignore"), "utf8").split("\n").map((l) => l.trim());
report(ignore.some((l) => /^\/?docs\/?$/.test(l)), ".vercelignore excludes docs/ (the runbook is never served)");

// Sections by "## " heading.
const sections = [];
lines.forEach((l, i) => { if (/^## /.test(l)) sections.push({ title: l.slice(3).trim(), start: i }); });
sections.forEach((s, k) => { s.end = k + 1 < sections.length ? sections[k + 1].start : lines.length; s.lines = lines.slice(s.start + 1, s.end); s.text = s.lines.join("\n"); });
const section = (re) => sections.find((s) => re.test(s.title));

// 1. Phases 0 to 9, each once, in order.
const phases = sections.filter((s) => /^Phase \d+: /.test(s.title));
const nums = phases.map((s) => Number(s.title.match(/^Phase (\d+):/)[1]));
report(JSON.stringify(nums) === JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), "phase headings '## Phase 0: ...' to '## Phase 9: ...' exist once each, in order (" + nums.join(",") + ")");

// 2. Every numbered step in a phase: [checklist ID(s)], Owner:, Pass:.
const ONE_ID = "(?:L(?:[1-9]|1[0-7])|S(?:[1-9]|[12]\\d|3[0-2])|T[1-8]|D(?:[1-9]|[1-3]\\d|4[0-7])|A(?:[1-9]|1[0-6])|G[1-5])(?:\\.\\d+[a-z]?)?";
const STEP = new RegExp("^(\\d+)\\. \\*\\*\\[(" + ONE_ID + "(?:, " + ONE_ID + ")*)\\]\\*\\* Owner: [^.]+\\..*\\bPass: \\S");
const allIds = new Set();
const stepsOf = {};
for (const ph of phases) {
  const steps = ph.lines.map((l, i) => ({ l, i })).filter(({ l }) => /^\d+\. /.test(l));
  const bad = steps.filter(({ l }) => !STEP.test(l));
  const seq = steps.map(({ l }) => Number(l.match(/^(\d+)\./)[1]));
  report(steps.length > 0 && bad.length === 0, ph.title + ": " + steps.length + " step(s), each with a valid checklist ID, an Owner and a Pass: check" + (bad.length ? " (bad: " + bad.map(({ l }) => l.slice(0, 60)).join(" | ") + ")" : ""));
  report(seq.every((n, k) => n === k + 1), ph.title + ": steps are numbered 1.." + steps.length);
  steps.forEach(({ l }) => { const m = l.match(STEP); if (m) m[2].split(", ").forEach((id) => allIds.add(id)); });
  stepsOf[ph.title.match(/^Phase (\d+)/)[1]] = steps.map(({ l }) => l);
}
const REQUIRED = ["L5", "L6", "L7.1", "L7.2", "L7.3", "L7.4", "L7.5", "L7.6", "L7.6b", "L7.7", "L8.1", "L8.2", "L8.3", "L9", "L10", "L11", "L12", "L13", "L14", "L15", "L16", "L17",
  "S12", "S13", "S15", "S17", "S20", "S21", "S23", "S24", "S26", "S31", "T1", "T7", "T8", "G5"];
const missing = REQUIRED.filter((id) => !allIds.has(id));
report(missing.length === 0, "the phases cover every launch checklist step (" + REQUIRED.length + " IDs)" + (missing.length ? "; missing: " + missing.join(", ") : ""));

const p = (n) => stepsOf[n] || [];
const idx = (arr, re) => arr.findIndex((l) => re.test(l));
// 3. The specific steps.
report(p(1).some((l) => /Docker/.test(l) && /pg_dump --version/.test(l)), "Phase 1: the backup prerequisite, Docker running or a pg_dump of the same major version");
report(p(2).some((l) => /Project count/i.test(l) && /Free plan/.test(l) && /pause staging/.test(l)), "Phase 2: the project-count check (Free plan limit; upgrade or pause staging)");
const restore = idx(p(2), /\[L5\].*Restore ONLY the committed public-schema fixture/);
const phase2 = phases.find((s) => /^Phase 2:/.test(s.title));
report(restore >= 0 && /psql "\$REHEARSAL_DB_URL" -v ON_ERROR_STOP=1 -f tests\/fixtures\/prod-schema\.sql/.test(phase2.text) && /exits 0/.test(p(2)[restore]) && /select count\(\*\) from public\.profiles/.test(p(2)[restore]) && /auth and storage schemas are never restored/.test(p(2)[restore]),
  "Phase 2: the public-schema-only restore with ON_ERROR_STOP, and its pass check (exit 0, profiles count runs)");
const rMarker = idx(p(2), /Marker bootstrap with `production`, BEFORE any migration/), rPush = idx(p(2), /supabase db push/);
report(rMarker >= 0 && rPush > rMarker, "Phase 2: the rehearsal sets the production marker before it applies the migrations");
report(p(2).some((l) => /STAGING ONLY/.test(l)), "Phase 2: the staging guard is proven on the production-marked rehearsal (STAGING ONLY)");
report(p(2).some((l) => /branch = the release branch only/.test(l) && /staging host's `\/api\/habits\/env` still returns the staging URL/.test(l)), "Phase 2: the rehearsal Preview env is scoped to the release branch, checked against the staging host");
const phase3 = phases.find((s) => /^Phase 3:/.test(s.title));
const mBoot = idx(p(3), /\[L7\.6\]\*\* .*Marker bootstrap FIRST/), mRepair = idx(p(3), /migration repair/), mPush = idx(p(3), /`supabase db push`/), mCron = idx(p(3), /\[L7\.6b\].*ops_cron_enable\.sql/), mPre = idx(p(3), /\[L7\.2\].*preflight_production\.sql/);
report(mBoot >= 0 && mRepair > mBoot && mPush > mBoot, "Phase 3: the marker bootstrap comes before migration repair and db push");
report(/insert into bm_private\.environment values \(true,'production'\) on conflict \(id\) do nothing;/.test(phase3.text) && !/bm_environment/.test(doc), "Phase 3: the bootstrap SQL marks bm_private.environment 'production' (no public.bm_environment anywhere)");
report(mPre >= 0 && mPre < mBoot && /read-only/.test(p(3)[mPre]), "Phase 3: the read-only preflight runs before anything changes");
report(mCron > mPush && /habits-cleanup, ops-check and ops-retention/.test(p(3)[mCron]), "Phase 3: ops_cron_enable.sql (L7 6b) runs after the migrations; pass lists the Track A job set");
report(p(3).some((l) => /\[L7\.7\]/.test(l) && /verify_production\.sql/.test(l) && /row count/.test(l)), "Phase 3: verify_production.sql and the preflight comparison after the migrations");
const pLive = idx(p(7), /PHOTOS_LIVE=1/), pMerge = idx(p(7), /Merge the launch PR/), pRules = idx(p(7), /\[S21\].*Ruleset switch/);
report(pLive >= 0 && pMerge === pLive + 1 && /Immediately before merging/.test(p(7)[pLive]), "Phase 7: PHOTOS_LIVE is set immediately before the L11 merge");
report(pRules > pMerge && ["static-unit", "db (15)", "db (17)", "browser (members)", "browser (flows)", "browser (tools)", "browser (habits)", "browser (launch)", "main-checks"].every((c) => p(7)[pRules].includes("`" + c + "`")), "Phase 7: the ruleset switch to the nine required checks comes after the merge");
report(p(6).some((l) => /\[S31\]/.test(l) && /docs\/ops\.md/.test(l)) && ["S23", "S24", "S26"].every((id) => p(6).some((l) => l.includes("[" + id + "]"))), "Phase 6: the staging alarm drill (S31) and the ops-watch and uptime steps (S23, S24, S26), pointing to docs/ops.md");
report(/max-age=63072000/.test(doc) && /D14-A/.test(doc), "HSTS follows D14-A (max-age=63072000 unless Tony confirms)");

// 4. Rollback plan with explicit triggers.
const rb = section(/^Rollback plan$/);
const triggers = rb ? rb.lines.filter((l) => /^- \*\*Trigger \d/.test(l)) : [];
report(!!rb, "a '## Rollback plan' section exists");
report(triggers.length >= 3 && triggers.some((l) => /more than 5 minutes/.test(l)) && triggers.some((l) => /10 times the 7-day hourly baseline/.test(l)) && triggers.some((l) => /data-isolation/.test(l)),
  "the rollback plan lists explicit triggers: sign-in down over 5 minutes, errors over 10x baseline, suspected data-isolation bug (" + triggers.length + " triggers)");
report(!!rb && /Instant Rollback/.test(rb.text) && /cron\.unschedule\('habits-dispatch'\)/.test(rb.text) && /never drop a table/.test(rb.text) && /mode = 'off'/.test(rb.text), "the rollback actions: Instant Rollback, unschedule dispatch, Habits kill switch, never drop user data");

// 5. CSP promotion.
const csp = section(/^CSP promotion$/);
report(!!csp && /14 consecutive days/.test(csp.text) && csp.text.includes("select message, count from ops.client_errors where kind='csp' and last_seen > now() - interval '14 days';") && /L17/.test(csp.text) && /D47-A/.test(csp.text),
  "CSP promotion: L17, 14 consecutive days, the ops.client_errors query, the D47-A photos exception");
report(!/\b(?:7|30) (?:consecutive )?days with zero/.test(doc), "no other waiting period than 14 days for the CSP");

// 6. Environment variables and tracks.
const env = section(/^Environment variables$/);
const NAMES = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "HABITS_SUPABASE_URL", "PHOTOS_SUPABASE_*", "HABITS_MODE", "HABITS_ALLOWED_HOSTS", "HABITS_PUSH_ENABLED", "HABITS_VAPID_PUBLIC_KEY", "HABITS_DISPATCH_SECRET", "HABITS_DISPATCH_ENABLED", "PHOTOS_LIVE", "CRON_SECRET", "OPS_HEALTH_SECRET", "VERCEL_ENV", "VERCEL_GIT_COMMIT_SHA"];
const envRows = env ? env.lines.filter((l) => /^\| /.test(l)).join("\n") : "";
const absent = NAMES.filter((n) => !envRows.includes(n));
report(!!env && /^\| Name \| Preview \(staging\) \| Production \| Owner \|$/m.test(env.text) && absent.length === 0, "the environment table has Name/Preview/Production/Owner columns and every variable" + (absent.length ? "; missing: " + absent.join(", ") : ""));
const bare = [...doc.matchAll(/(?<![A-Z_])DISPATCH_ENABLED/g)];
report(bare.length === 1 && /Never created/.test(doc.slice(doc.lastIndexOf("\n", bare[0].index), bare[0].index)), "DISPATCH_ENABLED without the HABITS_ prefix appears only in the 'Never created' line");
report(!!env && /HABITS_HEALTH_SECRET/.test(env.text) && /Never created/.test(env.text), "the never-created names are listed");
const tracks = section(/^Track A and Track B$/);
report(!!tracks && /\| Environment \| Track A \(D10-A, default\) \| Track B \(D10-B\) \|/.test(tracks.text) && /ops_cron_enable\.sql \/ ops_cron_disable\.sql/.test(tracks.text) && /scheduler_enable\.sql \/ scheduler_disable\.sql/.test(tracks.text), "the Track A / Track B tables (scripts and per-environment jobs)");

// 7. Rehearsal results table to fill.
const rr = section(/^Rehearsal results$/);
const rrRows = rr ? rr.lines.filter((l) => /^\| \d+ \|/.test(l)) : [];
report(!!rr && /^\| # \| Check \| Date \| Who \| Result \|$/m.test(rr.text) && rrRows.length >= 20, "a rehearsal results table with Date, Who and Result columns (" + rrRows.length + " checks)");

// 8. Reserved sections.
const RESERVED = [/^Auth steps \(P1\)$/, /^Sign-up policy \(P2\)$/, /^Deletion requests by email \(P7, D27-A\)$/, /^Hardening \(P8\)$/, /^Turning it on for the public \(P10\)$/];
report(RESERVED.every((re) => sections.filter((s) => re.test(s.title)).length === 1), "the reserved sections exist once each: Auth steps (P1), Sign-up policy (P2), Deletion requests by email (P7, D27-A), Hardening (P8), Turning it on for the public (P10)");
report(lines.filter((l) => l === "## Habits rollout").length === 1, "exactly one line '## Habits rollout' (tests/habits/launch-doc.test.js reads that section)");
const del = section(/^Deletion requests by email/);
report(!!del && /Delete user/.test(del.text) && /rows_left/.test(del.text) && /storage\.objects/.test(del.text) && /never in this public repo/.test(del.text), "the emailed-deletion process (D27-A): verify the sender, delete the user, check rows and Storage, keep requests out of the repo");

// 9. Public repo hygiene: no internal plan file names.
report(!/FIX-PLAN|CONTRACTS\.md|TONY-CHECKLIST|DECISIONS-AND-APPROVALS|PROGRESS\.md/.test(doc), "no internal plan file is named");

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
