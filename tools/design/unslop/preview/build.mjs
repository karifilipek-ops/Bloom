// Builds the before-and-after preview: one HTML file with the site's real pages in it, run twice side by side.
//   node tools/design/unslop/preview/build.mjs /tmp/preview.html
// BEFORE is this folder's site as it stands. AFTER is the same files with changes/*.mjs applied in the page by apply.mjs's own patch(),
// so the change that is approved is the change that was shown. Member pages run on the test suite's stand-in database (made-up member).
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { load, patch } from "../apply.mjs";
import { items, extras, site } from "./items.mjs";
const HERE = dirname(fileURLToPath(import.meta.url)), REPO = join(HERE, "../../../.."), OUT = process.argv[2] || join(HERE, "preview.html"), require = createRequire(import.meta.url);
const text = (p) => readFileSync(join(REPO, p), "utf8"), here = (p) => readFileSync(join(HERE, p), "utf8");
const page = (p) => [`/${p}/`, `${p}/index.html`];
const routes = Object.fromEntries([["/", "index.html"], ["/nowhere/", "404.html"], ...["calorie-calculator-tdee", "protein-calculator-1", "fiber-calculator", "vo2-max-calculator", "1-rep-max-calculator", "muscle-gain-potential-calculator", "how-long-should-i-diet-calculator", "where-do-you-rank", "supplement-research-index", "trending-weight-tracker", "profile", "privacy", "terms", "consumer-health-data"].map(page)]);
const files = {}, pics = {}, fonts = {}, TYPE = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", woff2: "font/woff2" };
const uri = (p) => `data:${TYPE[p.split(".").pop()]};base64,` + readFileSync(join(REPO, p)).toString("base64");
const add = (p) => { if (!(p in files) && existsSync(join(REPO, p))) files[p] = text(p); };
for (const f of Object.values(routes)) { add(f); for (const m of files[f].matchAll(/(?:src|href)="\/([\w.\/-]+\.(?:css|js|mjs))/g)) add(m[1]); }
// what those pages load once they run (measured with a network log of every page, signed in and out)
["members", "auth", "consent", "signin", "auth-member", "body-entry", "legal", "seo-faq", "analytics", "character-items", "characters", "line-icons", "profile-common", "dial-fields", "weight-copy", "weigh-ruler"].forEach((n) => add(`assets/js/${n}.js`));
add("assets/js/vendor/supabase-js-2.119.0.js"); add("assets/js/rep-chart.mjs"); add("assets/js/crest.mjs"); add("assets/room/manifest.json"); add("fiber-calculator/foods.csv");
readdirSync(join(REPO, "assets/css")).filter((f) => /^(members|auth|day|site|profile|weight-tracker|rank|consent|signin|character)/.test(f)).forEach((f) => add("assets/css/" + f));
["bcaas", "beetroot", "beta-alanine", "caffeine", "citrulline", "creatine", "fish-oil", "magnesium", "protein-powder", "vitamin-d"].forEach((n) => add(`supplement-research-index/data/${n}.json`)); add("supplement-research-index/data/index.js");
readdirSync(join(REPO, "where-do-you-rank/data")).filter((f) => /\.json$/.test(f)).forEach((f) => add("where-do-you-rank/data/" + f));
files["api/habits/env"] = `window.BM_HABITS_ENV={"enabled":true,"live":true,"vapidPublicKey":null,"pushReady":false};`;
files["ingest/static/array.js"] = "window.posthog={init(){},register(){},capture(){},identify(){},reset(){},get_distinct_id(){return 'anon'},opt_out_capturing(){},opt_in_capturing(){},has_opted_out_capturing(){return true}};";
// the stand-in database, as it is in the tests, wrapped for the browser
const mod = (name, src) => `${JSON.stringify(name)}:function(module,exports,require){${src}\n}`;
const H = require(join(REPO, "tests/members-harness.js")), legal = text("assets/js/legal.js");
files["__db.js"] = `(function(){var U=new TextEncoder(),D=new TextDecoder(),Buffer={isBuffer:function(){return false},byteLength:function(s){return U.encode(s).length},from:function(s,e){var b=e==="base64url"?Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),function(c){return c.charCodeAt(0)}):U.encode(s);return{toString:function(k){if(k==="base64url"||k==="base64"){var t="";b.forEach(function(c){t+=String.fromCharCode(c)});t=btoa(t);return k==="base64"?t:t.replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"")}return D.decode(b)}}}};
var process={env:{}},__dirname="",M={"crypto":function(m){m.exports={randomUUID:function(){return crypto.randomUUID?crypto.randomUUID():"id-"+Math.random()},createHash:function(){return{update:function(){return this},digest:function(){return""}}}}},"fs":function(m){m.exports={readFileSync:function(){return ${JSON.stringify(/(POLICY_VERSION):\s*"[^"]+"/.exec(legal)[0])}}}},"path":function(m){m.exports={join:function(){return""}}},
${mod("./lib/postgrest-fake", text("tests/lib/postgrest-fake.js"))},${mod("../assets/js/habits/logic.js", text("assets/js/habits/logic.js"))},${mod("harness", text("tests/members-harness.js").replace(/^async function member\([\s\S]*?^}\n/m, "function member(){}\n"))}},C={};
function require(n){if(!C[n]){if(!M[n])throw new Error("no "+n);var m={exports:{}};C[n]=m;M[n].call(m.exports,m,m.exports,require)}return C[n].exports}
window.__DB=function(seed){return require("harness").standIn({live:true,signedIn:true,seed:seed})}})();`;
const sb = H.standIn({ live: true, signedIn: true, seed: "established" }), far = JSON.parse(JSON.stringify(sb.session));
{ const p = far.access_token.split("."), c = JSON.parse(Buffer.from(p[1], "base64url")); c.exp = far.expires_at = 4102444800; far.expires_in = 1e8; p[1] = Buffer.from(JSON.stringify(c)).toString("base64url"); far.access_token = p.join("."); }
const session = { ls: { "sb-ibuoklisbfeomrtjedui-auth-token": JSON.stringify(far) } };
// pictures, once each
const names = new Set(); for (const [p, t] of Object.entries(files)) if (p !== "__db.js") for (const m of t.matchAll(/\/?(assets\/[\w./-]+\.(?:svg|png|webp|woff2))/g)) names.add(m[1]);
for (const d of ["assets/img/bodyfat", "assets/icons", "assets/icons/rank"]) readdirSync(join(REPO, d)).filter((f) => /\.(svg|png|webp)$/.test(f)).forEach((f) => names.add(`${d}/${f}`));
["kiki", "tiny"].forEach((c) => [1, 2, 3, 4].forEach((n) => names.add(`assets/img/${c}-build-${n}.png`))); readdirSync(join(REPO, "assets/room")).filter((f) => /\.(png|webp)$/.test(f) && !/preview|source/.test(f)).forEach((f) => names.add("assets/room/" + f));
const skipped = []; for (const n of [...names].sort()) { if (!existsSync(join(REPO, n)) || /img\/og\/|room\/(oobi|headphones)/.test(n)) continue; const u = uri(n); if (u.length > 9e5 && !/observatory|sprites/.test(n)) { skipped.push(n); continue; } (/woff2$/.test(n) ? fonts : pics)["/" + n] = u; }
const all = await load(), changes = Object.fromEntries(Object.entries(all).map(([k, c]) => [k, { id: c.id, variant: c.variant, ops: c.ops }]));
patch(Object.values(changes).filter((c) => c.variant !== "B"), (p) => (p in files ? files[p] : null));      // stops here if a change touches a file that isn't in the preview
const json = (id, o) => `<script type="application/json" id="${id}">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const fontCss = files["assets/css/fonts.css"].match(/@font-face\s*{[^}]*VT323[^}]*}/g).join("\n").replace(/\/assets\/[\w./-]+/g, (m) => fonts[m] || m);
let out = here("page.html").replace("/*CSS*/", () => fontCss + here("page.css"));
out = out.replace("<!--DATA-->", () => [json("d-files", files), json("d-pics", pics), json("d-fonts", fonts), json("d-changes", changes), json("d-routes", routes), json("d-session", session), json("d-frame", here("frame.js")), json("d-items", items), json("d-extras", extras), json("d-site", site), `<script>window.PATCH = ${patch.toString()};</script>`].join("\n"));
out = out.replace("/*JS*/", () => here("page.js"));
writeFileSync(OUT, out);
const kb = (o) => Math.round(JSON.stringify(o).length / 1e3) + " KB"; console.log(OUT, (out.length / 1e6).toFixed(2) + " MB", "files", Object.keys(files).length, kb(files), "pics", Object.keys(pics).length, kb(pics), "fonts", kb(fonts), "changes", kb(changes), skipped.length ? "left out: " + skipped : "");
