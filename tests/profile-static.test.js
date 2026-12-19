// Static checks for the profile area: things a grep over the repository can prove. No browser, no database.
// Run: node tests/profile-static.test.js
// Also: members.js defines habitsAllowed and habitsAsk once each and has no inline onclick= (P2); no staging file defines
// delete_my_account, setup-all.sql only inside its supabase/migrations parts (P2); the retired health-data path appears
// nowhere (C33).
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
function files(dir, re) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!/^(node_modules|vendor|\.)/.test(e.name)) walk(f); } else if (re.test(e.name)) out.push(f.split(path.sep).join("/"));
    }
  })(dir);
  return out.sort();
}
const site = files("assets/js", /\.js$/).concat(files("api", /\.(mjs|js)$/));
const count = (s, re) => (s.match(re) || []).length;
const holding = (re) => site.filter((f) => re.test(read(f)));

console.log("Account deletion: one flow, one copy set, one warning builder (members.js)");
{
  // the copy and the warning are written once; every entry (Settings, the invite card) uses BMMembers
  ok(JSON.stringify(holding(/Nothing was removed\. Try again, or email/)) === '["assets/js/members.js"]', "the deletion failure copy is only in members.js (" + holding(/Nothing was removed\. Try again, or email/).join(", ") + ")");
  ok(JSON.stringify(holding(/delete your account just now/)) === '["assets/js/members.js"]', "'Couldn't delete your account just now' is only in members.js");
  ok(JSON.stringify(holding(/This permanently deletes/)) === '["assets/js/members.js"]', "the warning is only built in members.js (" + holding(/This permanently deletes/).join(", ") + ")");
  ok(JSON.stringify(holding(/Your account and all your data were deleted/)) === '["assets/js/members.js"]', "the 'deleted' toast is only in members.js");
  const m = read("assets/js/members.js");
  ok(/function deleteAccount\(A, o\)/.test(m) && /function deleteWarning\(A\)/.test(m) && /deleteAccount: deleteAccount/.test(m) && /deleteWarning: deleteWarning/.test(m), "BMMembers.deleteAccount and BMMembers.deleteWarning exist");
  ok(/fetch\("\/api\/account\/delete"/.test(m) && (m.match(/fetch\(/g) || []).length === 1, "the page deletes with one POST /api/account/delete (no other fetch in members.js)");
  ok(/data-act="acct-delete"/.test(m) && /"Delete my account and data"/.test(m), "the invite card has 'Delete my account and data' (data-act=acct-delete)");
  const p = read("assets/js/profile.js");
  // the Privacy & support link to the photo page's zip button (P6) is a page link, not the Storage bucket
  ok(!/wipePhotos|function deleteAccount|delete_my_account|progress-photos/.test(p.split('href="/progress-photos/#pp-zip"').join("")), "profile.js has no deletion of its own (no wipePhotos, deleteAccount, delete_my_account or Storage)");
  ok(/M\.openDelete\(A, \{ settings: true \}\)/.test(p), "Settings opens the members.js flow");
  ok(JSON.stringify(holding(/rpc\(["']delete_my_account/)) === "[]", "no page calls rpc('delete_my_account') itself: the server does (D25-A)");
  ok(JSON.stringify(site.filter((f) => /\/admin\/users\//.test(read(f)))) === '["api/_lib/photos.mjs"]', "only the server's helper calls the admin API");
}

console.log("delete_my_account: v3 is the last definition, with the Storage guard first");
{
  const defs = files("supabase/migrations", /\.sql$/).filter((f) => /create or replace function public\.delete_my_account\(/i.test(read(f)));
  ok(defs[defs.length - 1] === "supabase/migrations/20261220001000_delete_my_account_v3.sql", "the last migration that defines it is 20261220001000_delete_my_account_v3.sql (" + defs.join(", ") + ")");
  const v3 = read("supabase/migrations/20261220001000_delete_my_account_v3.sql");
  const guard = v3.search(/progress-photos/), del = v3.search(/delete from auth\.users/);
  ok(guard > 0 && del > guard && /errcode = '55000'/.test(v3) && /security definer/i.test(v3) && /search_path = ''/.test(v3), "v3 checks for photo files (55000 'photos remain') before it deletes the account");
  ok(/grant execute on function public\.delete_my_account\(\) to authenticated/i.test(v3) && /revoke all on function public\.delete_my_account\(\) from public, anon, authenticated, service_role/i.test(v3), "v3: only a signed-in user may call it");
  const staging = files("supabase/staging", /\.sql$/).filter((f) => !/setup-all\.sql$/.test(f) && /function public\.delete_my_account\(/i.test(read(f)));
  ok(staging.length === 0, "no staging file defines its own delete_my_account (" + staging.join(", ") + ")");
}

console.log("members.js: one definition each, no inline handlers");
{
  const src = read("assets/js/members.js");
  const fa = count(src, /\bfunction\s+habitsAllowed\s*\(/g);
  const va = count(src, /\bvar\s+habitsAsk\b/g);
  const fk = count(src, /\bfunction\s+habitsAsk\s*\(/g);
  ok(fa === 1, "exactly one 'function habitsAllowed' (" + fa + ")");
  // habitsAsk is the cached promise habitsAllowed shares; it is declared once, as a var (a function of that name is a
  // second definition too)
  ok(va + fk === 1, "exactly one habitsAsk definition (var " + va + ", function " + fk + ")");
  const inline = src.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /onclick=/i.test(l));
  ok(!inline.length, "no 'onclick=' in assets/js/members.js" + inline.map(([n, l]) => "\n        line " + n + ": " + l.trim().slice(0, 120)).join(""));
}

console.log("delete_my_account is defined only in supabase/migrations");
{
  const DEF = /function\s+(public\.)?"?delete_my_account"?\s*\(/i;
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "supabase/staging"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((f) => f && /\.sql$/.test(f) && fs.existsSync(path.join(ROOT, f)));
  ok(files.length > 3, "staging SQL files found (" + files.length + ")");
  const hits = [];
  for (const f of files) {
    const lines = read(f).split("\n");
    if (f === "supabase/staging/setup-all.sql") {
      // which part each line belongs to: the builder writes "-- ====\n-- <part path>\n-- ====" before every part
      let part = "(header)";
      lines.forEach((l, i) => {
        const m = /^-- (supabase\/\S+\.sql)\s*$/.exec(l);
        if (m && /^-- =+\s*$/.test(lines[i - 1] || "") && /^-- =+\s*$/.test(lines[i + 1] || "")) part = m[1];
        if (DEF.test(l) && !/^supabase\/migrations\//.test(part)) hits.push(f + ":" + (i + 1) + " (part " + part + ")");
      });
    } else {
      lines.forEach((l, i) => { if (DEF.test(l)) hits.push(f + ":" + (i + 1)); });
    }
  }
  ok(!hits.length, "no staging file defines delete_my_account" + hits.map((h) => "\n        " + h).join(""));
  const mig = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => /\.sql$/.test(f) && /create\s+(or\s+replace\s+)?function\s+public\.delete_my_account\s*\(/i.test(read("supabase/migrations/" + f)));
  ok(mig.length >= 1, "delete_my_account is defined in supabase/migrations (" + mig.join(", ") + ")");
}

console.log("no link or reference to the retired health-data path");
{
  const OLD = "/privacy/" + "health-data/";            // built here so this file doesn't match itself
  let out = "";
  try { out = execFileSync("git", ["grep", "-n", "-F", "--untracked", "-e", OLD, "--", ".", ":!node_modules"], { cwd: ROOT, encoding: "utf8" }); }
  catch (e) { if (e.status !== 1) throw e; }        // git grep exits 1 when nothing matches
  const lines = out.split("\n").filter(Boolean);
  ok(!lines.length, "'" + OLD + "' appears nowhere" + lines.slice(0, 10).map((l) => "\n        " + l.slice(0, 160)).join(""));
}

const p1js = execFileSync("git", ["ls-files", "assets/js"], { cwd: ROOT, encoding: "utf8" }).split("\n")
  .filter((f) => /\.(js|mjs)$/.test(f) && !f.startsWith("assets/js/vendor/") && fs.existsSync(path.join(ROOT, f)));
const p1grep = (re) => p1js.filter((f) => re.test(read(f)));

console.log("P1: no Google One Tap");
let hits = p1grep(/oneTap|ONE_TAP_HOST|accounts\.google\.com\/gsi|google\.accounts\.id/);
ok(!hits.length, "no oneTap, ONE_TAP_HOST or Google Identity Services script in assets/js" + (hits.length ? " (" + hits.join(", ") + ")" : ""));
ok(!/GOOGLE_CLIENT_ID/.test(read("assets/js/auth.js")), "auth.js has no Google client id (only Supabase's redirect flow)");
const hosts = read("tests/hosts.test.js");
ok(!/ONE_TAP_HOST\\s\*=|ONE_TAP_HOST accepts/.test(hosts) && /authRules\.length === 1\b/.test(hosts), "tests/hosts.test.js has no ONE_TAP_HOST exemption: auth.js may have one host rule only");
ok(!/One Tap/i.test(read("docs/data-inventory.md")), "docs/data-inventory.md no longer mentions One Tap");

console.log("P1: one sign-in component, one in-app rule");
hits = p1grep(/signInHTML/);
ok(!hits.length, "no signInHTML string surfaces left (BMAuth.mountSignIn only)" + (hits.length ? " (" + hits.join(", ") + ")" : ""));
hits = p1grep(/Instagram\|FBAN/).sort();
ok(hits.length === 2 && hits[0] === "assets/js/auth-off.js" && hits[1] === "assets/js/auth.js",
  "the in-app browser regex exists only in auth.js and its accounts-off stand-in auth-off.js (" + hits.join(", ") + ")");
const auth = read("assets/js/auth.js"), authOff = read("assets/js/auth-off.js");
// One rule in two files: auth-off.js (loaded by layout.js instead of auth.js while accounts are off) carries a copy of
// auth.js's in-app lines, from "var UA =" to stub(), and the two copies must stay byte for byte the same.
const inAppLines = (src) => { const m = src.match(/\n(  var UA = [^\n]*\n[\s\S]*?\n  function stub\(\) \{[^\n]*\n)/); return m ? m[1] : null; };
const inAuth = inAppLines(auth), inOff = inAppLines(authOff);
ok(!!inAuth && /var IN_APP = \/Instagram\|FBAN/.test(inAuth) && /var APP_NAME = /.test(inAuth) && inAuth.split("\n").length >= 7,
  "auth.js's in-app lines (UA, IN_APP, APP_NAME, stub()) are found as one block");
ok(!!inAuth && inAuth === inOff, "auth-off.js's in-app lines are byte for byte auth.js's" + (inAuth && inOff && inAuth !== inOff ? " (they differ)" : inOff ? "" : " (not found in auth-off.js)"));
ok((authOff.match(/window\.BMAuth = /g) || []).length === 1 && /window\.BMAuth = stub\(\);/.test(authOff), "auth-off.js's one BMAuth is stub(), which carries inApp and appName");
const firstReturn = auth.search(/\n\s+return;\s*\n/), inAppAt = auth.indexOf("var IN_APP =");
ok(inAppAt > 0 && inAppAt < firstReturn, "auth.js decides IN_APP before its first early return");
const stubs = (auth.match(/window\.BMAuth = stub\(\);/g) || []).length, literal = (auth.match(/window\.BMAuth = \{ enabled: false/g) || []).length;
ok(stubs >= 3 && literal === 0, `every accounts-off BMAuth is stub(), which carries inApp and appName (${stubs} stubs, ${literal} other literals)`);
ok(/function stub\(\) \{[^\n]*inApp: IN_APP, appName: APP_NAME/.test(auth), "stub() carries inApp and appName");
ok(/inApp: IN_APP,\s*\n\s*appName: APP_NAME/.test(auth), "the full BMAuth carries inApp and appName");
ok(!/emailRedirectTo/.test(auth), "auth.js sends codes, never links (no emailRedirectTo)");
ok(/\{ email: email, options: \{ shouldCreateUser: true \} \}/.test(auth), "BMAuth.emailCode asks for a code with shouldCreateUser and nothing else");
const wt = read("assets/js/weight-tracker.js");
ok(!/var IN_APP|IN_APP =/.test(wt) && /window\.BMAuth && window\.BMAuth\.inApp/.test(wt), "weight-tracker.js reads BMAuth.inApp when drawing, never at load");
ok(/esc\(L\.MIN_AGE\)/.test(auth) && !/you&rsquo;re \d+ or older/.test(auth), "the legal line's age comes from BMLegal.MIN_AGE, never a literal in auth.js");

console.log("P1: code-only email templates (runbook S4)");
for (const t of ["confirm-signup.html", "magic-link.html"]) {
  const f = "supabase/production/email-templates/" + t, src = fs.existsSync(path.join(ROOT, f)) ? read(f) : "";
  ok(/\{\{ \.Token \}\}/.test(src) && !/ConfirmationURL|\bhref=|RedirectTo|TokenHash/.test(src), f + " sends {{ .Token }} only, with no link");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
