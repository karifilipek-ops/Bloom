// Builds the before-and-after preview: one HTML file holding the site's real page twice per item.
//   node tools/motion/preview/build.js [out.html]
// BEFORE is the site at BASE below. AFTER is the same files with patches/NN.patch applied by git, nothing else: the patch that is
// approved is the patch that is shown. To put approved items on the site, in order: git apply --3way tools/motion/preview/patches/01.patch (and so on; any mix applies).
const { execSync } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const HERE = __dirname, REPO = process.env.REPO || path.join(HERE, "../../.."), OUT = process.argv[2] || path.join(HERE, "preview.html");
const BASE = process.env.BASE_REF || "32ea385", ITEMS = ["01", "02", "03", "04", "05", "06", "07"];
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pv-")), sh = (c, cwd) => execSync(c, { cwd, stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1e9 });
const PAGE = "calorie-calculator-tdee/index.html";
const CSS = ["fonts", "site", "day", "profile", "weight-tracker", "members", "auth"].map((n) => `assets/css/${n}.css`), JS = ["layout", "sky", "calc", "members"].map((n) => `assets/js/${n}.js`);

function tree(name, patches) {
  const d = path.join(TMP, name); sh(`git clone -q --shared --no-checkout "${REPO}" "${d}"`); sh(`git checkout -q ${BASE}`, d);
  patches.forEach((p) => sh(`git apply --3way "${path.join(HERE, "patches", p + ".patch")}" 2>&1`, d));
  return (f) => fs.readFileSync(path.join(d, f), "utf8");
}
const base = tree("base", []), files = {}, use = { base: {} };
[PAGE, ...CSS, ...JS].forEach((f) => { files[f] = base(f); });
for (const [name, list] of [...ITEMS.map((i) => [i, [i]]), ["all", ITEMS]]) {
  const t = tree(name, list); use[name] = {};
  [PAGE, ...CSS, ...JS].forEach((f) => { const s = t(f); if (s !== files[f]) { files[f + "@" + name] = s; use[name][f] = f + "@" + name; } });
}
// The pictures, once each, for both phones. (site.css also names art of pages that aren't shown here: left out.)
const member = JSON.parse(fs.readFileSync(path.join(HERE, "member-page.json"), "utf8")), pics = {}, TYPE = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", woff2: "font/woff2" };
const add = (p) => { const f = path.join(TMP, "base", p); if (fs.existsSync(f)) pics["/" + p] = `data:${TYPE[p.split(".").pop()]};base64,` + fs.readFileSync(f).toString("base64"); };
const named = (s) => [...s.matchAll(/\/(assets\/[\w./-]+\.(?:svg|png|webp|woff2))/g)].map((m) => m[1]);
const body = files[PAGE].match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
new Set([...named(body), ...named(files[CSS[0]]), ...named(files[CSS[2]]), ...named(member.body)]).forEach(add);
fs.readdirSync(path.join(TMP, "base/assets/img/bodyfat")).forEach((n) => add("assets/img/bodyfat/" + n));

const json = (id, o) => `<script type="application/json" id="${id}">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const read = (f) => fs.readFileSync(path.join(HERE, f), "utf8");
let page = read("page.html").replace("/*CSS*/", () => base(CSS[0]).replace(/\/assets\/[\w./-]+/g, (m) => pics[m] || m) + read("page.css"));
page = page.replace("<!--DATA-->", () => [json("d-files", files), json("d-use", use), json("d-pics", pics), json("d-member", member), json("d-frame", read("frame.js")), json("d-items", JSON.parse(read("items.json")))].join("\n"));
page = page.replace("/*JS*/", () => read("page.js"));
fs.writeFileSync(OUT, page); fs.rmSync(TMP, { recursive: true });
console.log(OUT, (page.length / 1e6).toFixed(2) + " MB", Object.keys(files).filter((f) => f.includes("@")).join(" "));
