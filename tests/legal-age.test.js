// One age rule and one policy version everywhere. The ages come from assets/js/legal.js (BMLegal.MIN_AGE for
// accounts, BMLegal.PHOTOS_MIN_AGE for Progress photos); the Terms, the privacy page and every sign-in sentence
// state exactly those numbers, and no other age phrase ("<n> or older", "<n>+", "at least <n>", "over <n>",
// "<n> years old" and the like, in pages or built in scripts) appears on the site. No file other than legal.js
// defines a consent or policy version. Run: node tests/legal-age.test.js   (no installs needed)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const list = (xs) => (xs.length ? ": " + xs.join("; ") : "");
function tracked(...specs) { return execFileSync("git", ["ls-files", "-z", "--", ...specs], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean); }

// Same page constant as tests/privacy-coverage.test.js: the published page.
const PRIVACY_PAGE = "privacy/index.html";
const TERMS_PAGE = "terms/index.html";

const ENT = { amp: "&", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', middot: "\u00b7", ndash: "-", mdash: "-", gt: ">", lt: "<", quot: '"' };
const plain = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&([a-z]+);/gi, (m, e) => ENT[e.toLowerCase()] || m).replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
// The text of the element with this id: a <section> to its end tag, a heading to the next heading of the same level.
function section(html, id) {
  const m = new RegExp('<(\\w+)[^>]*\\sid="' + id + '"[^>]*>').exec(html);
  if (!m) return null;
  const tag = m[1].toLowerCase(), rest = html.slice(m.index);
  if (/^h[1-6]$/.test(tag)) { const end = rest.slice(m[0].length).search(new RegExp("<h[1-" + tag[1] + "][\\s>]", "i")); return plain(end < 0 ? rest : rest.slice(0, m[0].length + end)); }
  const end = rest.indexOf("</" + tag + ">");
  return plain(end < 0 ? rest : rest.slice(0, end));
}

const sb = { window: {} };
vm.runInNewContext(read("assets/js/legal.js"), sb);
const L = sb.window.BMLegal || {};
const MIN = L.MIN_AGE, PH = L.PHOTOS_MIN_AGE;

console.log("1. The constants (assets/js/legal.js)");
ok(MIN === 16, "BMLegal.MIN_AGE is 16 (D17-A): " + MIN);
ok(PH === 18, "BMLegal.PHOTOS_MIN_AGE is 18 (D18): " + PH);
ok(Object.isFrozen(sb.window.BMLegal), "BMLegal is frozen, so no page can change an age at run time");

console.log("2. The Terms, the privacy page and the consumer health data page state those ages");
{
  const t = section(read(TERMS_PAGE), "eligibility");
  ok(!!t, TERMS_PAGE + " has an #eligibility section");
  ok(!!t && t.includes(MIN + " or older to create an account"), "Terms #eligibility: '" + MIN + " or older to create an account'");
  ok(!!t && t.includes(PH + " or older to use Progress photos"), "Terms #eligibility: '" + PH + " or older to use Progress photos'");
  const p = read(PRIVACY_PAGE), kids = section(p, "children"), photos = section(p, "photos");
  ok(!!kids && kids.includes(MIN + " or older to create an account"), "privacy #children: '" + MIN + " or older to create an account'");
  ok(!!kids && kids.includes(PH + " or older to use Progress photos"), "privacy #children: '" + PH + " or older to use Progress photos'");
  ok(!!kids && kids.includes("under " + MIN), "privacy #children: 'under " + MIN + "' for accounts to be deleted");
  ok(!!photos && photos.includes(PH + " or older"), "privacy #photos: '" + PH + " or older'");
}

console.log("3. Sign-in sentences read the age from BMLegal (where present)");
{
  // The account age: since 2026-12-23 the health-data sheet's agree button (consent.js, "I'm <MIN_AGE>+ and I agree");
  // the sign-in line keeps only Terms and Privacy. Built in script from BMLegal, so no literal number may appear in it.
  const files = tracked("assets/js").filter((f) => /\.m?js$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const lines = [];
  for (const f of files) read(f).split("\n").forEach((l, i) => { if (/you confirm you(?:'|\u2019|&rsquo;)re/i.test(l)) lines.push({ f, i: i + 1, l }); });
  if (!lines.length) ok(true, "no sign-in age sentence in assets/js yet (P1 renders it via BMLegal; checked once it exists)");
  for (const x of lines) ok(/BMLegal\.MIN_AGE/.test(x.l) && !/\d+\s+or older/.test(x.l), x.f + ":" + x.i + " the sign-in age sentence uses BMLegal.MIN_AGE, not a literal");
}

console.log("4. No other age phrase on the site");
// Age phrasings: "<n> or older", "<n> years old / years or older / years and over / of age", "under <n>", "aged <n>",
// "at least <n>", "over <n>" and "<n>+". Each number must be the rule for its context (photos: PHOTOS_MIN_AGE, else
// MIN_AGE). The looser forms ("under", "aged", "at least", "over", "<n>+") count only near a word about who may use
// the site, so the calculators' age brackets ("Under 35", "61+", "if you're 50+"), "at least 3 sets" or "x + 1" in
// code don't.
const ELIG = /\b(?:account|accounts|sign(?:ing)?[ -]?(?:in|up)|eligib\w*|must be|confirm|children|child|kids|younger|anyone|someone|members?|photos?|bodymath|terms|privacy)\b/i;
const NOT_AGE = "(?!\\s*(?:%|kg|lb|g\\b|years?\\b(?!\\s+(?:old|of\\s+age))|yrs?\\b|minutes|mins?\\b|hours|days|weeks|months|MB|sets|reps|times|characters|chars|px|cm|in\\b))";
const AGE_RX = new RegExp(
  "\\b(\\d{1,2})\\s+or\\s+older\\b" +                                        // 1: 16 or older
  "|\\b(\\d{1,2})\\s+years?\\s+(?:or\\s+older|old|and\\s+(?:over|older|up)|of\\s+age)\\b" + // 2: 16 years old
  "|\\b(?:under|aged)\\s+(\\d{1,2})\\b" + NOT_AGE +                          // 3: under 16, aged 16
  "|\\b(?:at\\s+least|over)\\s+(\\d{1,2})\\b" + NOT_AGE +                   // 4: at least 16, over 16
  "|\\b(\\d{1,2})\\s?\\+(?![+=\\d])" + NOT_AGE,                              // 5: 16+
  "gi");
// A script that builds an age phrase must take the number from BMLegal: a string literal that continues one after a
// number ("or older", " years old", "+ to sign up") or ends right before one ("at least " + n).
const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const STARTS_AGE = /^\s*(?:or older|years? (?:old|or older|and (?:over|older|up)|of age)|\+\s*(?:only\b|to (?:sign|create|use|join)\b))/i;
const ENDS_AGE = /\b(?:at least|aged|must be)\s*$/i;
// after an 'at least' literal: + <one expression> + a literal that starts with a unit (so not an age)
const UNIT_AFTER = /^\s*\+\s*[\w.$]+(?:\([^()"'`]*\))?\s*\+\s*["'`](?:\\u00a0|\s)*(?:%|kg|lb|g\b|g\/|mg|cal|kcal|calories|cm|in\b|min|reps|sets|days|weeks)/i;
// The one age that is an answer, not a limit: the visitor's own, on 1-Rep Max's ruler ("30 years old"). Only its drawing and its unit's one definition are left out.
const OWN_AGE = [/<div class="dial" id="you-dial"><svg [\s\S]*?<\/svg>(?=\s*<\/div>)/g, /\bwhat: "age", word: "years old"/g];
const ownAge = (t) => OWN_AGE.reduce((s, rx) => s.replace(rx, " "), t);
function ageScan(f, t, isJs) {
  const bad = [], found = [];
  for (const m of t.matchAll(AGE_RX)) {
    const loose = m[3] || m[4] || m[5], n = +(m[1] || m[2] || loose);
    const around = t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60);
    if (loose && !ELIG.test(around)) continue;          // "Under 35" (a bracket), "under 30 minutes", "i + 1"
    const before = t.slice(Math.max(0, m.index - 160), m.index), sentence = before.slice(Math.max(before.lastIndexOf(". "), before.lastIndexOf("? "), before.lastIndexOf("! ")) + 1);
    const clause = (t.slice(m.index + m[0].length).match(/^[^,.;()]*/) || [""])[0];
    const photo = /photo/i.test(clause) || (/photo/i.test(sentence) && !/account/i.test(clause));
    const want = photo ? PH : MIN;
    if (n !== want) bad.push(f + ": '" + m[0].trim() + "' (expected " + want + (photo ? ", photos" : ", accounts") + ")"); else found.push(n);
  }
  if (isJs) for (const m of t.matchAll(LITERAL)) {
    const body = m[0].slice(1, -1), after = t.slice(m.index + m[0].length, m.index + m[0].length + 4);
    if (!STARTS_AGE.test(body) && !(ENDS_AGE.test(body) && /^\s*\+/.test(after))) continue;
    // "At least " + g(x) + "\u00a0g/day": the value is followed by a unit literal (grams, calories...), not an age
    if (!STARTS_AGE.test(body) && UNIT_AFTER.test(t.slice(m.index + m[0].length, m.index + m[0].length + 80))) continue;
    const near = t.slice(Math.max(0, m.index - 80), m.index + m[0].length + 80);
    if (!/BMLegal\.(MIN_AGE|PHOTOS_MIN_AGE)/.test(near)) bad.push(f + ": an age phrase built without BMLegal: " + m[0].slice(0, 60));
  }
  return { bad, found };
}
{
  // Public pages (what .vercelignore deploys) plus the privacy draft, and every first-party script.
  const ignored = /^(tools|tests|supabase|docs|supplement-check\/docs|\.github)\//;
  const html = tracked("*.html").filter((f) => !ignored.test(f)).concat([PRIVACY_PAGE]);
  const js = tracked("assets/js").filter((f) => /\.m?js$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const bad = [], seen = { [MIN]: 0, [PH]: 0 };
  const add = (r) => { bad.push(...r.bad); r.found.forEach((n) => seen[n]++); };
  for (const f of html) add(ageScan(f, plain(ownAge(read(f))), false));
  for (const f of js) add(ageScan(f, ownAge(read(f)), true));
  ok(!bad.length, "every age phrase in " + html.length + " pages and " + js.length + " scripts is " + MIN + " (accounts) or " + PH + " (photos)" + list(bad));
  ok(seen[MIN] >= 2 && seen[PH] >= 3, "the scan found the known age phrases (" + seen[MIN] + " at " + MIN + ", " + seen[PH] + " at " + PH + ")");
}
{
  // The scan itself: other phrasings with the wrong age are caught; the right ages and non-age numbers are not.
  const caught = [
    ["page", "You must be 13+ to create an account."],
    ["page", "You must be at least 13 to create an account."],
    ["page", "Accounts are for people over 13."],
    ["page", "You must be 13 years or older to sign up."],
    ["page", "Anyone 13 years old can make an account."],
    ["page", "Members must be 21 years and over."],
    ["page", "Progress photos are for adults aged 16 and up."],
    ["page", "Progress photos: 16+ only."],
    ["page", "Not for children under 13."],
    ["script", 'var t = "You must be " + 13 + "+ to sign up";'],
    ["script", 'el.textContent = "You must be at least " + age + " to create an account";'],
    ["script", 'msg = "Confirm you\'re " + n + " years old";'],
    ["script", 'msg = `You are ${n} or older`;'.replace("${n} or older", "${n}") + ' + " or older"'],
  ];
  const missed = caught.filter(([k, t]) => !ageScan("sample", t, k === "script").bad.length).map(([, t]) => t);
  ok(!missed.length, "the scan catches '<n>+', 'at least <n>', 'over <n>', '<n> years old/or older/and over', 'aged', 'under' and age phrases built in scripts (" + caught.length + " samples)" + list(missed));
  const dial = '<div class="dial" id="you-dial"><svg viewBox="0 0 1 1"><text>30</text><text>years old</text></svg></div>';
  ok(!ageScan("sample", plain(ownAge(dial)), false).bad.length && ageScan("sample", plain(ownAge(dial + "<p>Anyone 13 years old can join.</p>")), false).bad.length === 1 && ageScan("sample", plain(ownAge(dial.replace("you-dial", "other"))), false).bad.length === 1 && ageScan("sample", ownAge('row: { what: "age", word: "years old" }; msg = n + " years old";'), true).bad.length === 1, "the visitor's own age on the ruler is no limit, and a wrong limit beside it is still caught");
  const fine = [
    ["page", "You must be " + MIN + " or older to create an account, and " + PH + " or older to use Progress photos."],
    ["page", "Do at least 3 sets of 8 reps; rest over 2 minutes; under 30 minutes a day."],
    ["page", "Train for over 10 years; 5+ days a week."],
    ["script", 'var line = "By continuing you confirm you\'re " + BMLegal.MIN_AGE + " or older";'],
    ["script", "for (var i = 0; i < n; i++) total = total + 1; x = 2 + y;"],
    ["script", 'el.textContent = p.collapsed ? "At least " + g(p.low) + "\\u00a0g/day" : "";'],
  ];
  const flagged = fine.filter(([k, t]) => ageScan("sample", t, k === "script").bad.length).map(([, t]) => t + " -> " + ageScan("sample", t, k === "script").bad.join(", "));
  ok(!flagged.length, "the right ages, BMLegal-built phrases and non-age numbers pass (" + fine.length + " samples)" + list(flagged));
}

console.log("5. One consent version source");
{
  const files = tracked(".").filter((f) => !f.startsWith("tests/") && !f.startsWith("docs/") && /\.(m?js|html|sql)$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const defs = [];
  for (const f of files) {
    if (f === "assets/js/legal.js") continue;
    const src = read(f);
    if (/CONSENT_VERSION/.test(src)) defs.push(f + " (CONSENT_VERSION)");
    if (/\bPOLICY_VERSION\s*[:=]/.test(src)) defs.push(f + " (defines POLICY_VERSION)");
  }
  ok(!defs.length, "no file other than assets/js/legal.js defines a consent or policy version (" + files.length + " files)" + list(defs));
  ok(/POLICY_VERSION:\s*"[^"]+"/.test(read("assets/js/legal.js")), "assets/js/legal.js defines POLICY_VERSION");
}

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
