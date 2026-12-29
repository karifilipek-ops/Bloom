// Static script-wiring checks (no browser, no network): the shared pager assets/js/fetch-all.js (window.BMFetchAll)
// is loaded by a plain, synchronous <script> before every script that uses it, there is one pager and no second
// implementation, and the member tables are never read with one capped query.
// Run: node tests/launch-config.test.js
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// the repo's files as git sees them (tracked and new, not ignored ones like node_modules); falls back to a walk outside a git checkout
function files(re) {
  let list;
  try { list = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean); }
  catch (e) {
    list = [];
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((x) => {
      if (x.name === "node_modules" || x.name.startsWith(".")) return;
      const p = d ? d + "/" + x.name : x.name;
      if (x.isDirectory()) walk(p); else list.push(p);
    });
    walk("");
  }
  return list.filter((f) => re.test(f) && fs.existsSync(path.join(ROOT, f)));
}
// the <script> tags of a page, in document order: { src, attrs, index }
function scripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>/gi; let m;
  while ((m = re.exec(html))) {
    const attrs = m[1], src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    out.push({ src: src ? src[1].replace(/[?#].*$/, "") : null, attrs, index: m.index });
  }
  return out;
}

const PAGER = "/assets/js/fetch-all.js";
// the scripts that call BMFetchAll, and which pages are exempt (Habits' demo page swaps in an in-memory backend
// before data.js, so data.js never pages there)
const USERS = ["/assets/js/weight-store.js", "/assets/js/body-data.js", "/assets/js/photos.js", "/assets/js/habits/data.js"];
const DEMO_BACKEND = "/assets/js/habits/demo-backend.js";

console.log("1. Every page that loads a user of the pager loads fetch-all.js first, synchronously");
const pages = files(/\.html$/);
let users = 0;
pages.forEach((f) => {
  const list = scripts(read(f));
  const pager = list.findIndex((s) => s.src === PAGER);
  list.forEach((s, i) => {
    if (!USERS.includes(s.src)) return;
    if (s.src === "/assets/js/habits/data.js" && list.slice(0, i).some((x) => x.src === DEMO_BACKEND)) return;
    users++;
    ok(pager >= 0 && pager < i, f + ": " + PAGER + " is loaded before " + s.src);
  });
  if (pager >= 0) ok(!/\b(async|defer)\b|type\s*=\s*["']module["']/i.test(list[pager].attrs), f + ": fetch-all.js is a plain synchronous script (no async, defer or module)");
});
ok(users >= 4, "found " + users + " page(s) loading weight-store.js, body-data.js, photos.js or habits/data.js (tracker, profile, progress photos, Habits)");
["trending-weight-tracker/index.html", "profile/index.html", "progress-photos/index.html", "habits/index.html"].forEach((f) => {
  ok(scripts(read(f)).some((s) => s.src === PAGER), f + " loads fetch-all.js");
});

console.log("2. Scripts loaded on demand: the page that loads the loader has fetch-all.js statically");
const js = files(/^assets\/js\/.*\.js$/).filter((f) => !/\/vendor\//.test(f));
js.forEach((f) => {
  const src = read(f);
  USERS.forEach((u) => {
    if (!new RegExp("loadScript\\(\\s*[\"']" + u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "[\"']").test(src)) return;
    // every page that loads this file must load fetch-all.js before it
    const loader = "/" + f;
    const hosts = pages.filter((p) => scripts(read(p)).some((s) => s.src === loader));
    ok(hosts.length > 0, f + " loads " + u + " on demand and is used by " + hosts.join(", "));
    hosts.forEach((p) => {
      const list = scripts(read(p)), at = list.findIndex((s) => s.src === loader), pager = list.findIndex((s) => s.src === PAGER);
      ok(pager >= 0 && pager < at, p + ": fetch-all.js is loaded statically before " + loader + " (which loads " + u + " later)");
    });
  });
});

console.log("3. One pager");
const defs = js.filter((f) => /\bfunction\s+BMFetchAll\b|\bBMFetchAll\s*=\s*function|\bP\.fetchAll\s*=|\bfetchAll\s*:/.test(read(f)));
ok(defs.length === 1 && defs[0] === "assets/js/fetch-all.js", "BMFetchAll is defined only in assets/js/fetch-all.js (found: " + (defs.join(", ") || "none") + ")");
const pfetch = js.filter((f) => /P\.fetchAll/.test(read(f)));
ok(pfetch.length === 0, "no P.fetchAll anywhere in assets/js" + (pfetch.length ? " (found in " + pfetch.join(", ") + ")" : ""));
const range = js.filter((f) => f !== "assets/js/fetch-all.js" && /\.range\(\s*from\b|from\s*\+=\s*1000/.test(read(f)));
ok(range.length === 0, "no offset paging loop next to it" + (range.length ? " (found in " + range.join(", ") + ")" : ""));

console.log("4. Member tables are never read with one capped query");
const five = js.filter((f) => /limit\(\s*5000\s*\)/.test(read(f)));
ok(five.length === 0, "no .limit(5000) in assets/js" + (five.length ? " (found in " + five.join(", ") + ")" : ""));
const TABLES = ["weight_log", "body_measurements", "progress_photo_sessions", "progress_photos"];
["assets/js/weight-store.js", "assets/js/body-data.js", "assets/js/photos.js", "assets/js/measure-panel.js", "assets/js/profile.js"].forEach((f) => {
  const lines = read(f).split("\n");
  lines.forEach((line, n) => {
    TABLES.forEach((t) => {
      const re = new RegExp("from\\(\"" + t + "\"\\)\\.select\\(", "g"); let m;
      while ((m = re.exec(line))) {
        const rest = line.slice(m.index);
        const viaPager = /^from\("[a-z_]+"\)\.select\("[^"]*"\); \}, \[/.test(rest.replace(/^from\("[a-z_]+"\)\.select\([A-Z_]+\)/, 'from("x").select("")')) &&
          /(BMFetchAll|fetchAll\(\)|\ball)\(function \(\) \{ return c\.$/.test(line.slice(0, m.index));
        const oneRow = /^from\("[a-z_]+"\)\.select\([^;]*\.eq\("(id|taken_on|logged_on)"/.test(rest) || /\.maybeSingle\(\)|\.single\(\)|\.limit\(1\)/.test(rest);
        // one date's photos: unique (session_id, angle) with three angles, so at most 3 rows
        const oneDate = t === "progress_photos" && /^from\("progress_photos"\)\.select\([^;]*\.eq\("session_id"/.test(rest);
        ok(viaPager || oneRow || oneDate, f + ":" + (n + 1) + ": " + t + " is read " + (viaPager ? "through BMFetchAll" : oneRow ? "one row at a time" : oneDate ? "one date at a time (at most 3 rows)" : "with ONE capped query: " + rest.trim().slice(0, 100)));
      }
    });
  });
});
{
  const d = read("assets/js/habits/data.js");
  ok(/root\.BMFetchAll\(function \(\) \{ var b = cl\.from\(table\)\.select\(/.test(d), "assets/js/habits/data.js: selectAll is a thin wrapper over BMFetchAll");
  ok(!/from\("habit(s|_revisions|_entries|_week_pauses)"\)/.test(d), "assets/js/habits/data.js: no habits table is read outside selectAll");
  ok(/maxPages:\s*HISTORY_MAX_PAGES/.test(d) && /HISTORY_MAX_PAGES = 50\b/.test(d), "assets/js/habits/data.js: Habits pages at most 50 times");
  const sel = (t) => new RegExp('selectAll\\("' + t + '", "[^"]*", \\[([^\\]]*)\\]').exec(d);
  const cols = (t) => (new RegExp('selectAll\\("' + t + '", "([^"]*)"').exec(d) || [])[1];
  ok((sel("habits") || [])[1] === '"id"' && (sel("habit_revisions") || [])[1] === '"habit_id", "effective_from"' && (sel("habit_entries") || [])[1] === '"habit_id", "local_date"' && (sel("habit_week_pauses") || [])[1] === '"habit_id", "week_start"',
    "assets/js/habits/data.js: each table pages on its primary key");
  ok(cols("habit_entries") === "habit_id, local_date, value, skipped, version" && cols("habit_revisions") === "habit_id, effective_from, target, days" && cols("habit_week_pauses") === "habit_id, week_start",
    "assets/js/habits/data.js: the tables that grow every day are read with explicit columns (" + ["habit_entries", "habit_revisions", "habit_week_pauses"].map(cols).join(" / ") + ")");
}
{
  const p = read("assets/js/profile.js");
  ok(/from\("saved_results"\)\.select\("id, calculator, inputs, results, calculated_at"\)\.order\("calculated_at", \{ ascending: false \}\)\.range\(0, SAVED_CAP - 1\)/.test(p) && /SAVED_CAP = 1000\b/.test(p),
    "assets/js/profile.js: saved results (capped at 1,000 by the database) are read with .range(0, 999)");
  // the 'latest 1,000' note follows whether the last read came back full, not how many rows are left after deletes,
  // and a delete from a full window reads it again (refillSaved) with the same query
  ok(/if \(data\.full\) h \+= '<p class="mb-note pf-capnote"/.test(p) && !/data\.rows\.length >= SAVED_CAP\) h \+=/.test(p),
    "assets/js/profile.js: the cap note shows while the last saved-results read was full (data.full), not by the rows left after a delete");
  ok((p.match(/if \((?:id\.slice\(0, 1\) === "r" && )?data\.full\) refillSaved\(\)/g) || []).length === 2 && /function refillSaved\(\) \{[\s\S]{0,200}A\.client\(\)\.then\(readSaved\)/.test(p),
    "assets/js/profile.js: both saved-result deletes (Saved results and a history sheet) refill a full window with the same read");
}

console.log("5. The shared error classifier (assets/js/sb-errors.js, window.BMErrors, C27): one file, a plain synchronous script before the area scripts on every member page and before every script that uses it");
{
  const ERR = "/assets/js/sb-errors.js";
  const MEMBER_PAGES = ["profile/index.html", "profile/character/index.html", "trending-weight-tracker/index.html", "progress-photos/index.html", "habits/index.html", "habits/demo/index.html"];
  // every first-party script on a member page counts as an area script here (the env script from /api is not one),
  // except the error monitor: X4 makes /assets/js/monitor.js the first script on every page (tests/monitor-order.test.js),
  // and it may come before sb-errors.js only because it never uses BMErrors (checked just below)
  const MONITOR = "/assets/js/monitor.js";
  ok(!/\bBMErrors\b/.test(read("assets/js/monitor.js").replace(/^\s*\/\/.*$/gm, "")), "monitor.js never uses BMErrors, so it may load before sb-errors.js");
  // the page trip (handoff.js) has to run in the <head>, before the page is drawn; it never talks to the database either
  const TRIP = "/assets/js/handoff.js";
  ok(!/\bBMErrors\b|\bsupabase\b/i.test(read("assets/js/handoff.js").replace(/^\s*\/\/.*$/gm, "")), "handoff.js never uses BMErrors or the database, so it may load before sb-errors.js");
  MEMBER_PAGES.forEach((f) => {
    const list = scripts(read(f)).filter((s) => s.src);
    const at = list.findIndex((s) => s.src === ERR);
    ok(at >= 0 && list.filter((s) => s.src === ERR).length === 1, f + " loads " + ERR + " once");
    if (at < 0) return;
    ok(!/\b(async|defer)\b|type\s*=\s*["']module["']/i.test(list[at].attrs), f + ": sb-errors.js is a plain synchronous script");
    const firstArea = list.findIndex((s) => /^\/assets\/js\//.test(s.src) && s.src !== ERR && s.src !== MONITOR && s.src !== TRIP);
    ok(firstArea > at, f + ": sb-errors.js comes before the first area script (" + (list[firstArea] || {}).src + ")");
  });
  // wherever a script that uses BMErrors is loaded, the classifier comes first
  const users = js.filter((f) => f !== "assets/js/sb-errors.js" && /\bBMErrors\b/.test(read(f)));
  ok(users.includes("assets/js/photos.js"), "assets/js/photos.js classifies errors through BMErrors");
  users.forEach((u) => {
    const loader = "/" + u;
    files(/\.html$/).filter((f) => scripts(read(f)).some((s) => s.src === loader)).forEach((f) => {
      const list = scripts(read(f)), at = list.findIndex((s) => s.src === loader), cls = list.findIndex((s) => s.src === ERR);
      ok(cls >= 0 && cls < at && !/\b(async|defer)\b|type\s*=\s*["']module["']/i.test(list[cls].attrs), f + ": sb-errors.js is a plain synchronous script before " + loader);
    });
  });
  // home and the calculators no longer link members.js: layout.js loads it where accounts can be on (data-members),
  // and it must put the classifier in first, in both of its ways of loading (written into the page, or added in order)
  {
    const lay = read("assets/js/layout.js");
    const at = lay.indexOf('M_ERR = "/assets/js/sb-errors.js"'), js2 = lay.indexOf('M_JS = "/assets/js/members.js"');
    ok(at >= 0 && js2 > at, "layout.js's members loader names sb-errors.js before members.js");
    ok(/document\.write\([^;]*M_ERR[^;]*M_JS/.test(lay), "layout.js writes sb-errors.js into the page before members.js");
    ok(/mJs\.async = false/.test(lay) && /mErr\.async = false/.test(lay) && /\[mCss, mErr, mJs\]/.test(lay), "layout.js adds sb-errors.js before members.js with async off, so they run in that order");
    const lazy = files(/\.html$/).filter((f) => scripts(read(f)).some((s) => s.src === "/assets/js/layout.js" && /data-members/.test(s.attrs)));
    ok(lazy.includes("index.html") && lazy.filter((f) => /calculator/.test(f)).length >= 8, "home and the calculators load members.js through layout.js (" + lazy.join(", ") + ")");
  }
  // one classifier
  const kinds =js.filter((f) => /\bBMErrors\s*=|root\.BMErrors\s*=/.test(read(f)));
  ok(kinds.length === 1 && kinds[0] === "assets/js/sb-errors.js", "BMErrors is defined only in assets/js/sb-errors.js (found: " + (kinds.join(", ") || "none") + ")");
  ok(files(/^assets\/js\/.*\.js$/).filter((f) => /\bkind\s*:\s*kind\b/.test(read(f)) && /\bwithStatus\b/.test(read(f))).join() === "assets/js/sb-errors.js", "one classifier: only sb-errors.js defines kind + withStatus");
}

console.log("6. Weigh-in writes keep their HTTP status, and the weigh-in sheet has its rule and words");
{
  ["assets/js/weight-store.js", "assets/js/auth.js", "assets/js/profile-common.js"].forEach((f) => {
    const src = read(f);
    const bare = src.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /throw\s+[\w.\[\]]+\.error\b/.test(l));
    ok(!bare.length, f + ": every failed Supabase result is thrown with its status (sbErr / BMErrors.withStatus)" + (bare.length ? " (bare at line " + bare.map((x) => x[0]).join(", ") + ")" : ""));
    ok(/function sbErr\(r\) \{ return window\.BMErrors \? window\.BMErrors\.withStatus\(r\) : Object\.assign\(r\.error, \{ status: r\.status \}\); \}/.test(src), f + ": sbErr hands over to BMErrors.withStatus, with the same rule inline");
  });
  // the pages that open BMMembers.logWeight load the weight rule and the weight words before the script that opens it
  [["profile/index.html", "/assets/js/profile.js"], ["trending-weight-tracker/index.html", "/assets/js/weight-tracker.js"]].forEach(([f, opener]) => {
    const list = scripts(read(f)), at = list.findIndex((s) => s.src === opener);
    ["/assets/js/weight-validate.js", "/assets/js/weight-copy.js"].forEach((need) => {
      const i = list.findIndex((s) => s.src === need);
      ok(i >= 0 && i < at, f + ": " + need + " is loaded before " + opener);
    });
  });
}

console.log("7. The tracker loads the import rules (weight-import.js) after the weight rule and before the page script");
{
  const list = scripts(read("trending-weight-tracker/index.html")), at = (src) => list.findIndex((s) => s.src === src);
  const v = at("/assets/js/weight-validate.js"), imp = at("/assets/js/weight-import.js"), page = at("/assets/js/weight-tracker.js");
  ok(v >= 0 && imp > v && imp < page && imp >= 0 && !/\b(async|defer|type)\b/i.test(list[imp].attrs), "trending-weight-tracker: weight-validate.js < weight-import.js < weight-tracker.js, a plain synchronous script");
  const src = read("assets/js/weight-tracker.js");
  ok(!/function (parseCsv|hkParse)\b|Date\.parse/.test(src), "weight-tracker.js keeps no parser of its own (no parseCsv, hkParse or Date.parse): every import path goes through BMWeightImport");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
