// Static checks for the profile and sign-in area. Run: node tests/profile-static.test.js   (no installs needed)
// P1: Google One Tap is gone for good (no loader, no host rule, no exemption in tests/hosts.test.js), sign-in UI comes
// only from BMAuth.mountSignIn, and the in-app browser rule lives only in auth.js.
"use strict";
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const js = execFileSync("git", ["ls-files", "assets/js"], { cwd: ROOT, encoding: "utf8" }).split("\n")
  .filter((f) => /\.(js|mjs)$/.test(f) && !f.startsWith("assets/js/vendor/") && fs.existsSync(path.join(ROOT, f)));
const grep = (re) => js.filter((f) => re.test(read(f)));

console.log("P1: no Google One Tap");
let hits = grep(/oneTap|ONE_TAP_HOST|accounts\.google\.com\/gsi|google\.accounts\.id/);
ok(!hits.length, "no oneTap, ONE_TAP_HOST or Google Identity Services script in assets/js" + (hits.length ? " (" + hits.join(", ") + ")" : ""));
ok(!/GOOGLE_CLIENT_ID/.test(read("assets/js/auth.js")), "auth.js has no Google client id (only Supabase's redirect flow)");
const hosts = read("tests/hosts.test.js");
ok(!/ONE_TAP_HOST\\s\*=|ONE_TAP_HOST accepts/.test(hosts) && /authRules\.length === 1\b/.test(hosts), "tests/hosts.test.js has no ONE_TAP_HOST exemption: auth.js may have one host rule only");
ok(!/One Tap/i.test(read("docs/data-inventory.md")), "docs/data-inventory.md no longer mentions One Tap");

console.log("P1: one sign-in component, one in-app rule");
hits = grep(/signInHTML/);
ok(!hits.length, "no signInHTML string surfaces left (BMAuth.mountSignIn only)" + (hits.length ? " (" + hits.join(", ") + ")" : ""));
hits = grep(/Instagram\|FBAN/);
ok(hits.length === 1 && hits[0] === "assets/js/auth.js", "the in-app browser regex exists only in auth.js (" + hits.join(", ") + ")");
const auth = read("assets/js/auth.js");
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
