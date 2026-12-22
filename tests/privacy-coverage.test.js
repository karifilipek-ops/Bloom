// Privacy coverage: the privacy page describes everything in docs/data-inventory.md, every public database table
// and every third-party host the site's code talks to, so a new table or host without policy text fails CI.
// Also: the health-table list agrees in three places, the policy version and effective date, the required sections,
// the one health-data URL and no "One Tap" (sections 1-7, X6); then the profile-area checks (sections 8-15, P9):
// deletion steps, sign-in, retention, export, sign-out, limits, error reports, browser keys, the save-queue size.
// One file for contract C23. Run: node tests/privacy-coverage.test.js   (no installs needed)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const { execFileSync } = require("child_process");
const { parse } = require("./lib/data-inventory.js");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const list = (xs) => (xs.length ? ": " + xs.join(", ") : "");

// The privacy page under test. The rewrite is a draft until Tony signs it off; sign-off copies it to
// privacy/index.html, and this constant then becomes "privacy/index.html" (the only line to change).
const PRIVACY_PAGE = "docs/drafts/privacy.html";
const HEALTH_PAGE = "consumer-health-data/index.html";
const LEGAL_PAGES = [PRIVACY_PAGE, "terms/index.html", HEALTH_PAGE];

// The health-table list of contract C9 (the consent trigger's tables). The consent migration
// (supabase/migrations/*_consent.sql, built by the database part of X6) is checked against it once it exists.
const C9_HEALTH_TABLES = ["saved_results", "weight_log", "body_measurements", "progress_photo_sessions", "progress_photos", "habits", "profiles"];
// Hosts that carry no personal data: structured-data vocabulary, social profile links and the site itself.
const NOT_THIRD_PARTY = /^(schema\.org|(www\.)?instagram\.com|(www\.)?bodymath\.io|trainbloom-calculators\.vercel\.app)$/;

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", middot: "\u00b7", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] || m));
}
const norm = (s) => decode(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const text = (html) => norm(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
const dataInv = (html) => new Set([...html.matchAll(/\bdata-inv="([^"]+)"/g)].map((m) => m[1]));
function legal() {
  const sb = { window: {} };
  vm.runInNewContext(read("assets/js/legal.js"), sb);
  return sb.window.BMLegal;
}
function tracked(...specs) { return execFileSync("git", ["ls-files", "-z", "--", ...specs], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean); }

const rows = parse(path.join(ROOT, "docs", "data-inventory.md"));
const priv = read(PRIVACY_PAGE), privText = text(priv), privInv = dataInv(priv);
const L = legal();
ok(!!L && typeof L.POLICY_VERSION === "string", "assets/js/legal.js defines BMLegal.POLICY_VERSION (" + (L && L.POLICY_VERSION) + ")");

console.log("1. Every inventory row is on the privacy page (" + PRIVACY_PAGE + ")");
{
  const noInv = rows.filter((r) => !privInv.has(r.slug)).map((r) => r.item);
  ok(!noInv.length, "every inventory row has data-inv=\"<slug>\" on the privacy page (" + rows.length + " rows)" + list(noInv));
  const noKw = rows.filter((r) => !r.privacy_keyword || !privText.includes(norm(r.privacy_keyword))).map((r) => r.item + " (" + r.privacy_keyword + ")");
  ok(!noKw.length, "every row's privacy_keyword phrase appears on the privacy page" + list(noKw));
  const stray = [...privInv].filter((s) => !rows.some((r) => r.slug === s));
  ok(!stray.length, "every data-inv on the privacy page names an inventory row" + list(stray));
  const noSrc = rows.filter((r) => !r.source.trim()).map((r) => r.item);
  ok(!noSrc.length, "every inventory row has a non-empty source" + list(noSrc));
}

console.log("2. Every public database table is in the inventory and on the privacy page");
{
  // supabase/migrations (production) and the staging-only parts (Habits, XP, photos), not the generated setup-all.sql.
  const sql = tracked("supabase/migrations/*.sql", "supabase/staging/habits/*.sql", "supabase/staging/overlay/*.sql");
  const tables = new Set();
  for (const f of sql) for (const m of read(f).matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)"?([a-z_][a-z0-9_]*)"?/gi)) tables.add(m[1].toLowerCase());
  ok(tables.size >= 3 && tables.has("saved_results") && tables.has("weight_log") && tables.has("profiles"), "found the public tables (" + tables.size + " in " + sql.length + " SQL files)");
  const inInv = (t) => rows.filter((r) => new RegExp("\\bpublic\\." + t + "\\b").test(r.table_or_place));
  const missingInv = [...tables].filter((t) => !inInv(t).length);
  ok(!missingInv.length, "every public table appears as public.<table> in the inventory's table_or_place" + list(missingInv));
  const missingPage = [...tables].filter((t) => inInv(t).length && !inInv(t).some((r) => privInv.has(r.slug)));
  ok(!missingPage.length, "every public table's inventory row has its data-inv on the privacy page" + list(missingPage));
}

console.log("3. Every third-party host in assets/js and api is in the inventory and on the privacy page");
{
  const files = tracked("assets/js", "api").filter((f) => /\.(m?js|json)$/.test(f));
  const hosts = {};
  for (const f of files) for (const m of read(f).matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
    const h = m[1].toLowerCase();
    if (!NOT_THIRD_PARTY.test(h)) (hosts[h] = hosts[h] || new Set()).add(f);
  }
  // hosts that appear only in a comment (an example, not a request): each must still be only in // comment lines
  const COMMENT_ONLY = { "cdn.jsdelivr.net": "an example of a third-party script host in a monitor.js comment (the photo silhouette is served from bodymath.io)" };
  for (const h of Object.keys(COMMENT_ONLY)) {
    const inCode = [...(hosts[h] || [])].filter((f) => read(f).split("\n").some((l) => l.includes("https://" + h) && !/^\s*\/\//.test(l)));
    ok(!inCode.length, h + " appears only in comments (" + COMMENT_ONLY[h] + ")" + list(inCode));
    delete hosts[h];
  }
  const names = Object.keys(hosts).sort();
  // accounts.google.com is in a script only while the One Tap loader is (P1 removed it; the Google redirect goes through Supabase)
  const known = /ONE_TAP_HOST/.test(read("assets/js/auth.js")) ? "accounts.google.com" : "ibuoklisbfeomrtjedui.supabase.co";
  ok(names.length >= 5 && names.includes(known), "found the third-party hosts (including " + known + ") (" + names.length + "): " + names.join(", "));
  const rowFor = (h) => rows.filter((r) => r.table_or_place.toLowerCase().includes(h));
  const missingInv = names.filter((h) => !rowFor(h).length).map((h) => h + " (" + [...hosts[h]].join(", ") + ")");
  ok(!missingInv.length, "every host is named in an inventory row's table_or_place" + list(missingInv));
  const missingPage = names.filter((h) => rowFor(h).length && !rowFor(h).some((r) => privInv.has(r.slug)) && !privText.includes(h));
  ok(!missingPage.length, "every host is on the privacy page (its row's data-inv, or the host name)" + list(missingPage));
}

console.log("4. One health-table list: inventory == consent migration == consumer health data page");
{
  const health = rows.filter((r) => r.health === "yes");
  const invTables = [...new Set(health.map((r) => (r.table_or_place.match(/^public\.([a-z_]+)/) || [])[1]).filter(Boolean))].sort();
  const want = [...C9_HEALTH_TABLES].sort();
  ok(JSON.stringify(invTables) === JSON.stringify(want), "the inventory's health: yes tables equal the C9 consent list (" + invTables.join(", ") + ")" +
    (JSON.stringify(invTables) === JSON.stringify(want) ? "" : " vs " + want.join(", ")));
  const consent = tracked("supabase/migrations/*_consent.sql");
  if (consent.length) {
    const src = read(consent[0]);
    const absent = want.filter((t) => !new RegExp("\\b" + t + "\\b").test(src));
    ok(consent.length === 1 && !absent.length, "the consent migration (" + consent.join(", ") + ") names every health table" + list(absent));
  } else ok(true, "no consent migration yet (supabase/migrations/*_consent.sql): the C9 list above is the reference until it lands");
  const page = dataInv(read(HEALTH_PAGE));
  const slugs = health.map((r) => r.slug).sort();
  const pageSlugs = [...page].sort();
  ok(JSON.stringify(slugs) === JSON.stringify(pageSlugs), "the categories on /consumer-health-data/ (data-inv) equal the inventory's health: yes rows" +
    (JSON.stringify(slugs) === JSON.stringify(pageSlugs) ? " (" + slugs.length + ")" : ": page " + pageSlugs.join(", ") + " vs inventory " + slugs.join(", ")));
}

console.log("5. Effective date and version");
{
  const DATE = /^(\d{4}-\d{2}-\d{2}|(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4})$/;
  for (const f of LEGAL_PAGES) {
    const h = read(f);
    const vers = [...h.matchAll(/<span data-policy-version>([^<]*)<\/span>/g)].map((m) => m[1].trim());
    ok(vers.length === 1 && vers[0] === L.POLICY_VERSION, f + ": the version shown equals BMLegal.POLICY_VERSION (" + vers.join(", ") + ")");
    const other = [...decode(h.replace(/<[^>]+>/g, " ")).matchAll(/\bVersion\s+([0-9][0-9a-z-]*)/g)].map((m) => m[1]).filter((v) => v !== L.POLICY_VERSION);
    ok(!other.length, f + ": every 'Version <x>' on the page is the current version" + list(other));
    const eff = [...h.matchAll(/<span data-effective>([^<]*)<\/span>/g)].map((m) => decode(m[1]).trim());
    ok(eff.length >= 1 && new Set(eff).size === 1, f + ": one effective date, shown the same everywhere on the page");
    // Until sign-off the drafts carry the owner's placeholder; once it is filled in it must be an exact date.
    if (eff[0] && /^TONY:/.test(eff[0])) ok(/^effective: tony:/.test(text((h.match(/<p class="updated">[\s\S]*?<\/p>/) || [""])[0])), f + ": the 'Effective:' line holds the owner's placeholder (the exact-date check applies once it is filled in)");
    else ok(!!eff[0] && DATE.test(eff[0]), f + ": the effective date is exact (YYYY-MM-DD or 'Month D, YYYY'): " + eff[0]);
  }
}

console.log("6. Required sections on the privacy page");
{
  const ids = new Set([...priv.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const need = ["rights", "retention", "children", "health-data", "processors", "contact", "photos"];
  const missing = need.filter((id) => !ids.has(id));
  ok(!missing.length, "sections #" + need.join(", #") + " exist" + list(missing));
}

console.log("7. One health-data URL, no One Tap");
{
  const all = tracked(".").filter((f) => !f.startsWith("tests/") && !/\.(png|jpe?g|gif|webp|woff2?|ttf|ico|mp4|tflite|wasm|pdf)$/i.test(f));
  const bad = all.filter((f) => { try { return read(f).includes("/privacy/health-data"); } catch (e) { return false; } });
  ok(!bad.length, "no file outside tests/ contains /privacy/health-data (the only URL is /consumer-health-data/)" + list(bad));
  const ignored = /^(tools|tests|supabase|docs|supplement-check\/docs|\.github)\//;
  const html = tracked("*.html").filter((f) => !ignored.test(f)).concat([PRIVACY_PAGE]);
  const tapHtml = html.filter((f) => /One\s+Tap/.test(decode(read(f).replace(/<[^>]+>/g, " "))));
  ok(!tapHtml.length, "no public HTML page (" + html.length + ", incl. the privacy draft) mentions One Tap" + list(tapHtml));
  // P1 removes the One Tap code (ONE_TAP_HOST and the gsi loader) from auth.js and the comment that names it in
  // layout.js ("One Tap" is the Google product name; "in one tap" as plain copy is fine). Until then those two files are the only ones allowed to mention it; afterwards no script may.
  const js = tracked("assets/js").filter((f) => /\.m?js$/.test(f) && !f.startsWith("assets/js/vendor/"));
  const oneTapCode = /ONE_TAP_HOST/.test(read("assets/js/auth.js"));
  const allowed = oneTapCode ? ["assets/js/auth.js", "assets/js/layout.js"] : [];
  const tapJs = js.filter((f) => /One\s*Tap|ONE_TAP/.test(read(f)) && !allowed.includes(f));
  ok(!tapJs.length, "no script in assets/js mentions One Tap" + (oneTapCode ? " (except auth.js and layout.js until P1 removes the One Tap code)" : "") + list(tapJs));
}


// ---------- P9 (profile area): the live page and the full policy ----------
// The full policy is privacy/index.html once it carries data-policy-version, PRIVACY_PAGE (the draft) until then;
// the deletion-step check runs on both.
const pText = (h) => decode(String(h).replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
const h2section = (html, id) => { const m = String(html).match(new RegExp('<h2 id="' + id + '"[\\s\\S]*?(?=<h2[ >]|</article>)')); return m ? m[0] : ""; };
const invText = (html, slug) => { const m = String(html).match(new RegExp('<(\\w+)[^>]*data-inv="' + slug + '"[^>]*>([\\s\\S]*?)</\\1>')); return m ? pText(m[2]) : ""; };
const bySlug = Object.fromEntries(rows.map((r) => [r.slug, r]));
const live = read("privacy/index.html");
const full = /data-policy-version/.test(live) ? live : priv;
const fullText = pText(full);
console.log("8. Deleting your data (full policy: " + (full === live ? "privacy/index.html" : PRIVACY_PAGE) + ")");
{
  for (const [name, html] of [["privacy/index.html", live], ["full policy", full]]) {
    const t = pText(html);
    ok(!/on your profile page, tap Delete my account/i.test(t), name + ": no 'on your profile page, tap Delete my account'");
    // The live stage-1a interim text (PR #3, approved; until G3 publishes the full policy) says accounts aren't open
    // to the public and offers deletion by email only: it names no in-app deletion step at all. Any page that does
    // name one must start it in Settings; the full policy always must.
    const interim = html === live && html !== full && !/Delete (my )?account/.test(t);
    if (interim) ok(/Accounts aren't open to the public yet/.test(t) && /Email us from that address and we'll delete it/.test(t) && /mailto:anthony@trainbloom\.com/.test(html),
      name + ": the stage-1a interim text names no in-app deletion step and offers deletion by email ('Email us from that address and we'll delete it')");
    else ok(/Settings[^.]{0,60}Delete account/.test(t), name + ": deleting everything starts in Settings ('Settings ... Delete account')");
  }
  const rights = pText(h2section(full, "rights"));
  ok(/Settings \(the gear, top right\) > Delete account/.test(rights), "rights: 'Settings (the gear, top right) > Delete account'");
  ok(/type DELETE/.test(rights) && /Delete my account/.test(rights), "rights: the confirm step (type DELETE, Delete my account)");
  ok(/photo files are removed first|photos?[^.]{0,40}removed first/i.test(rights), "rights: photo files are removed first");
  ok(/again[^.]{0,60}(finish|safe)/i.test(rights), "rights: a failed deletion can be retried to finish");
  ok(!/immediately and permanently/i.test(fullText), "no 'immediately and permanently' (backups and analytics are kept for a time)");
}

console.log("9. Sign-in");
{
  const codes = invText(full, "email-codes");
  ok(/6-digit code/.test(codes) && /never a link/.test(codes), "email-code sign-in: a 6-digit code, never a link");
  ok(/Supabase/.test(codes), "email-code sign-in: Supabase sends it");
  const prov = (bySlug["email-codes"] || {}).processor || "";
  const provName = prov.split(";").map((s) => s.trim()).filter((s) => !/^Supabase/.test(s))[0] || "";
  ok(!!provName && codes.includes(provName) && pText(h2section(full, "processors")).includes(provName),
    "the email provider named in the inventory ('" + provName + "') is named in the email-code item and under processors");
  ok(!/One Tap|magic link|sign-in link/i.test(fullText.replace(/never a link/g, "")), "no One Tap or sign-in links described");
}

console.log("10. Retention: backups and analytics (D21-A, D22-A, D23-A)");
{
  const ret = pText(h2section(full, "retention"));
  ok(/backups?[^.]*(\d+ days|TONY \(S15\))/i.test(ret), "retention: the backup sentence (N days, or the S15 placeholder)");
  ok(/without cookies/.test(fullText) && /cookieless/.test(fullText), "analytics: cookieless, no cookies (D22-A)");
  ok(/doesn't run at all on your profile, Progress photos, Body measurements or Habits/.test(fullText) && /Trending Weight Tracker once you're signed in/.test(fullText),
    "analytics: not on member pages, and on the tracker only signed out (D21-A)");
  ok(/Global Privacy Control/.test(fullText), "analytics: Global Privacy Control honoured");
  ok(/isn't deleted with (it|your account)/.test(ret) && /PostHog keeps it for/.test(ret), "retention: analytics data is kept, and says so (D23-A)");
  ok(!/analytics keeps a random ID|gets a random account ID|only knows a random account ID/i.test(fullText), "no claim that analytics keeps or gets a random ID");
}

console.log("11. Export, sign-out, limits, error reports");
{
  const rights = pText(h2section(full, "rights"));
  ok(/Settings \(the gear, top right\) > Privacy & support > Download my data/.test(rights), "rights: export route 'Settings ... > Privacy & support > Download my data'");
  ok(/Download all photos/.test(rights) && /CSV/.test(rights), "rights: the photo zip and the weigh-in CSV");
  // Habits has its own export (Habits batch 4, H10: habit history CSV, habits CSV and the XP list). The rights section
  // describes it without naming the button, whose label waits on A10.
  ok(/Habits has its own data export/.test(rights) && /habit history/.test(rights) && /your habits/.test(rights) && /XP/.test(rights),
    "rights: the Habits data export is described (habit history, habits, XP)");
  ok(!/Download my habit data/.test(fullText), "rights: the Habits export button isn't named yet (A10)");
  ok(/sign(s|ing)? (you )?out[^.]{0,80}this (browser|device) only/i.test(pText(h2section(full, "storage"))), "storage: signing out is this device only (D16)");
  ok(/1,000 saved results/.test(fullText), "the 1,000 saved-results limit");
  const er = invText(full, "error-reports");
  ok(/30 days/.test(er) && /never includes your account/.test(er) && /signed in \(yes or no\)/.test(er), "error reports: 30 days, no account, signed in yes or no");
}

console.log("12. The save-queue size follows MAX_QUEUE in assets/js/auth.js");
{
  const mq = (read("assets/js/auth.js").match(/\bvar MAX_QUEUE\s*=\s*(\d+)\s*;/) || [])[1];
  ok(!!mq, "assets/js/auth.js defines MAX_QUEUE (" + mq + ")");
  const pageN = ((pText((full.match(/<code data-inv="results-waiting-to-save">[\s\S]*?<\/li>/) || [""])[0]).match(/up to ([\d,]+) results/) || [])[1]);
  ok(pageN === mq, "privacy page: bm.saveQueue holds 'up to " + pageN + " results' = MAX_QUEUE (" + mq + ")");
  const row = bySlug["results-waiting-to-save"] || {};
  const invN = (String(row.table_or_place).match(/up to ([\d,]+) results/) || [])[1];
  ok(invN === mq, "inventory: Results waiting to save says 'up to " + invN + " results' = MAX_QUEUE (" + mq + ")");
}

console.log("13. Every inventory row is described");
{
  const inv = new Set([...full.matchAll(/data-inv="([^"]+)"/g)].map((m) => m[1]));
  let b = rows.filter((r) => !inv.has(r.slug)).map((r) => r.slug);
  ok(!b.length, "every inventory row has a data-inv element" + list(b));
  b = [...inv].filter((s) => !bySlug[s]);
  ok(!b.length, "every data-inv names an inventory row" + list(b));
  b = rows.filter((r) => !fullText.toLowerCase().includes(r.privacy_keyword.toLowerCase())).map((r) => r.slug + " (" + r.privacy_keyword + ")");
  ok(!b.length, "every row's privacy_keyword is on the page" + list(b));
  const firstName = (cell) => (String(cell).match(/\b(Supabase|Vercel|PostHog|Google|Apple|Mozilla|Microsoft|GitHub|NIH|jsDelivr|OpenStax)\b/) || [])[1];
  b = rows.filter((r) => firstName(r.processor) && !fullText.includes(firstName(r.processor))).map((r) => r.slug);
  ok(!b.length, "every row's processor is named on the page" + list(b));
  b = rows.filter((r) => r.live === "yes" && (!r.retention || !r.delete)).map((r) => r.slug);
  ok(!b.length, "every live row has a retention and a delete route" + list(b));
}

console.log("14. Every profile-area browser key is in the inventory");
{
  const SRC = ["assets/js/auth.js", "assets/js/members.js", "assets/js/profile.js", "assets/js/profile-common.js", "assets/js/character-edit.js"];
  const keys = new Set(["-auth-token", "-auth-token-code-verifier", "bm.notrack"]);
  SRC.forEach((f) => { for (const m of read(f).matchAll(/["'](bm\.[A-Za-z]+(?:\.[A-Za-z]+)*[.:]?)["']/g)) keys.add(m[1]); });
  const places = rows.map((r) => r.table_or_place).join("\n");
  const b = [...keys].filter((k) => !places.includes(k));
  ok(!b.length, "every browser key the profile area uses is in the inventory (" + keys.size + " keys)" + (b.length ? ": missing " + b.join(", ") : ""));
  // bm.charDraft. arrives with Profile's character-edit change; until its code is on this branch the scan can't find
  // it, and the check is that its inventory row is already there.
  for (const k of ["bm.saveQueue", "bm.resume", "bm.pendingDelete", "bm.unblockAt.", "bm.oauth", "bm.toast", "bm.charDraft."]) {
    if (k === "bm.charDraft." && !keys.has(k)) ok(places.includes(k), "the inventory has " + k + " (its code comes with Profile's character draft)");
    else ok(keys.has(k), "the scan finds " + k);
  }
}

console.log("15. No " + "/privacy/" + "health-data/ link on the legal pages");   // built so this file holds no copy of the retired path
for (const f of ["privacy/index.html", PRIVACY_PAGE, "terms/index.html", HEALTH_PAGE]) ok(!/privacy\/health-data/.test(read(f)), f + ": no " + "/privacy/" + "health-data/ link");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
