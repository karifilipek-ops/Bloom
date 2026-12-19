// One age rule and one policy version everywhere. The ages come from assets/js/legal.js (BMLegal.MIN_AGE for
// accounts, BMLegal.PHOTOS_MIN_AGE for Progress photos); the Terms, the privacy page and every sign-in sentence
// state exactly those numbers, and no other "<n> or older" phrase appears on the site. No file other than legal.js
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

// Same page constant as tests/privacy-coverage.test.js: the draft until sign-off copies it to privacy/index.html.
const PRIVACY_PAGE = "docs/drafts/privacy.html";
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
  // The sign-in legal line (C33/A2): "By continuing you confirm you're <MIN_AGE> or older and agree to the Terms and
  // Privacy Policy." Built in script from BMLegal, so no literal number may appear in it.
  const files = tracked("assets/js").filter((f) => /\.m?js$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const lines = [];
  for (const f of files) read(f).split("\n").forEach((l, i) => { if (/you confirm you(?:'|\u2019|&rsquo;)re/i.test(l)) lines.push({ f, i: i + 1, l }); });
  if (!lines.length) ok(true, "no sign-in age sentence in assets/js yet (P1 renders it via BMLegal; checked once it exists)");
  for (const x of lines) ok(/BMLegal\.MIN_AGE/.test(x.l) && !/\d+\s+or older/.test(x.l), x.f + ":" + x.i + " the sign-in age sentence uses BMLegal.MIN_AGE, not a literal");
}

console.log("4. No other age phrase on the site");
{
  // Public pages (what .vercelignore deploys) plus the privacy draft, and every first-party script.
  const ignored = /^(tools|tests|supabase|docs|supplement-check\/docs|\.github)\//;
  const html = tracked("*.html").filter((f) => !ignored.test(f)).concat([PRIVACY_PAGE]);
  const js = tracked("assets/js").filter((f) => /\.m?js$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const bad = [], seen = { [MIN]: 0, [PH]: 0 };
  const scan = (f, t) => {
    // "<n> or older", "under <n>", "aged <n>": each number must be the rule for its context. A phrase is about photos
    // when "photo" appears in its own clause (up to the next , . ; or bracket) or earlier in its sentence.
    for (const m of t.matchAll(/\b(\d{1,2})\s+or\s+older\b|\b(?:under|aged)\s+(\d{1,2})\b(?!\s*(?:%|kg|lb|g\b|years?|minutes|hours|days|weeks|months|MB))/gi)) {
      const n = +(m[1] || m[2]);
      if (m[2] && !/\b(?:account|anyone|someone|children|child|kids|younger)\b/i.test(t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40))) continue;   // "under 1 year" of training, "under 30 minutes" and the like
      const before = t.slice(Math.max(0, m.index - 160), m.index), sentence = before.slice(Math.max(before.lastIndexOf(". "), before.lastIndexOf("? "), before.lastIndexOf("! ")) + 1);
      const clause = (t.slice(m.index + m[0].length).match(/^[^,.;()]*/) || [""])[0];
      const photo = /photo/i.test(clause) || (/photo/i.test(sentence) && !/account/i.test(clause));
      const want = photo ? PH : MIN;
      if (n !== want) bad.push(f + ": '" + m[0] + "' (expected " + want + (photo ? ", photos" : ", accounts") + ")"); else seen[n]++;
    }
  };
  for (const f of html) scan(f, plain(read(f)));
  for (const f of js) {
    const src = read(f);
    scan(f, src);
    // A script that builds an age phrase must take the number from BMLegal.
    for (const m of src.matchAll(/["'`]\s*or older/g)) {
      const before = src.slice(Math.max(0, m.index - 60), m.index);
      if (!/BMLegal\.(MIN_AGE|PHOTOS_MIN_AGE)/.test(before)) bad.push(f + ": an age phrase built without BMLegal near '" + src.slice(Math.max(0, m.index - 30), m.index + 12).replace(/\s+/g, " ") + "'");
    }
  }
  ok(!bad.length, "every age phrase in " + html.length + " pages and " + js.length + " scripts is " + MIN + " (accounts) or " + PH + " (photos)" + list(bad));
  ok(seen[MIN] >= 2 && seen[PH] >= 3, "the scan found the known age phrases (" + seen[MIN] + " at " + MIN + ", " + seen[PH] + " at " + PH + ")");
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
