// Static checks for the profile area: things a grep over the repository can prove. No browser, no database.
// Run: node tests/profile-static.test.js
"use strict";
const fs = require("fs");
const path = require("path");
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
  ok(!/wipePhotos|function deleteAccount|delete_my_account|progress-photos/.test(p), "profile.js has no deletion of its own (no wipePhotos, deleteAccount, delete_my_account or Storage)");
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
