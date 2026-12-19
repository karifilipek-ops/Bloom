// The self-hosted MediaPipe files (F4): every file in assets/vendor/mediapipe/0.10.21 and LICENSE matches
// SHA256SUMS (made by tools/vendor/fetch-mediapipe.sh), nothing is there that SHA256SUMS doesn't list, the README
// records the library licence (Apache-2.0) and, on its own line, the model's; photo-silhouette.js and
// tests/body.browser.js no longer reach jsDelivr, Google storage or the npm registry for MediaPipe. Once the person
// photo fixture lands (F12: tests/fixtures/photos/person.jpg listed in tests/fixtures/README.md), its hash must match.
//   node tests/vendor-hashes.test.mjs
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "assets/vendor/mediapipe"), VER = "0.10.21";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const walk = (d, base = d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join("/")];
});

console.log("1. assets/vendor/mediapipe matches SHA256SUMS");
const sumsFile = path.join(DIR, "SHA256SUMS");
ok(existsSync(sumsFile), "SHA256SUMS exists");
const sums = new Map();
if (existsSync(sumsFile)) for (const line of readFileSync(sumsFile, "utf8").split("\n").filter(Boolean)) {
  const m = /^([0-9a-f]{64})  (\S+)$/.exec(line);
  ok(!!m, "SHA256SUMS line is '<sha256>  <path>': " + line.slice(0, 80));
  if (m) sums.set(m[2], m[1]);
}
const vendored = existsSync(path.join(DIR, VER)) ? walk(path.join(DIR, VER)).map((f) => VER + "/" + f) : [];
const expected = ["LICENSE", `${VER}/vision_bundle.mjs`, `${VER}/wasm/vision_wasm_internal.js`, `${VER}/wasm/vision_wasm_internal.wasm`,
  `${VER}/wasm/vision_wasm_nosimd_internal.js`, `${VER}/wasm/vision_wasm_nosimd_internal.wasm`, `${VER}/deeplab_v3.tflite`];
for (const f of expected) ok(sums.has(f), "SHA256SUMS lists " + f);
for (const f of ["LICENSE", ...vendored]) {
  const p = path.join(DIR, f);
  ok(sums.has(f) && existsSync(p) && sha(p) === sums.get(f), f + " matches SHA256SUMS");
}
for (const f of sums.keys()) ok(existsSync(path.join(DIR, f)), "listed file is present: " + f);
const everything = existsSync(DIR) ? walk(DIR).filter((f) => f !== "SHA256SUMS" && f !== "README.md") : [];
const extra = everything.filter((f) => !sums.has(f));
ok(extra.length === 0, "no file anywhere under assets/vendor/mediapipe that SHA256SUMS doesn't list (README.md and SHA256SUMS aside) (" + extra.join(", ") + ")");
ok(vendored.every((f) => statSync(path.join(DIR, f)).size > 0), "no vendored file is empty");

console.log("2. Licences");
const lic = existsSync(path.join(DIR, "LICENSE")) ? readFileSync(path.join(DIR, "LICENSE"), "utf8") : "";
ok(/Apache License\s+Version 2\.0, January 2004/.test(lic) && /END OF TERMS AND CONDITIONS/.test(lic), "LICENSE is the Apache License 2.0 text");
const readme = existsSync(path.join(DIR, "README.md")) ? readFileSync(path.join(DIR, "README.md"), "utf8") : "";
const lines = readme.split("\n");
const libLine = lines.find((l) => /library licence/i.test(l)), modelLine = lines.find((l) => /model licence/i.test(l));
ok(!!libLine && /Apache-2\.0/.test(libLine) && /package\.json license field of @mediapipe\/tasks-vision@0\.10\.21/.test(libLine) && /ships no LICENSE file/.test(libLine),
  "README names Apache-2.0 for the library, from the package.json license field (the tarball ships no LICENSE file)");
ok(!!modelLine && modelLine !== libLine && /deeplab_v3\.tflite/.test(modelLine), "README has a separate model-licence line for deeplab_v3.tflite");
ok(!!modelLine && /model card/i.test(modelLine), "the model licence is taken from the MediaPipe model card (or marked to confirm from it), never assumed");

console.log("3. No third-party MediaPipe hosts left");
const silh = readFileSync(path.join(ROOT, "assets/js/photo-silhouette.js"), "utf8");
ok(!silh.includes("cdn.jsdelivr.net") && !silh.includes("storage.googleapis.com"), "photo-silhouette.js has no cdn.jsdelivr.net or storage.googleapis.com");
ok(silh.includes(`"/assets/vendor/mediapipe/" + VER`) || silh.includes(`/assets/vendor/mediapipe/${VER}`), "photo-silhouette.js points at /assets/vendor/mediapipe/" + VER);
const body = readFileSync(path.join(ROOT, "tests/body.browser.js"), "utf8");
ok(!body.includes("npm pack") && !body.includes("tasks-vision"), "tests/body.browser.js has no 'npm pack' or 'tasks-vision' download");
ok(!body.includes("mediapipe-models"), "tests/body.browser.js doesn't download or route the model");
const ignore = existsSync(path.join(ROOT, ".vercelignore")) ? readFileSync(path.join(ROOT, ".vercelignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : [];
ok(!ignore.some((l) => /^\/?(assets|assets\/vendor|assets\/vendor\/mediapipe)(\/.*)?$/.test(l) || l === "*.wasm" || l === "*.tflite" || l === "*.mjs"), ".vercelignore doesn't exclude assets/vendor (or its file types)");

console.log("4. The person photo fixture (F12), once it lands");
const person = path.join(ROOT, "tests/fixtures/photos/person.jpg"), fixReadme = path.join(ROOT, "tests/fixtures/README.md");
const row = existsSync(fixReadme) ? readFileSync(fixReadme, "utf8").split("\n").find((l) => /person\.jpg/.test(l)) : null;
if (existsSync(person) && row) {
  const m = /\b([0-9a-f]{64})\b/i.exec(row);
  ok(!!m && sha(person) === m[1].toLowerCase(), "tests/fixtures/photos/person.jpg matches the SHA256 in tests/fixtures/README.md");
} else console.log("  NOTE person.jpg fixture not committed and listed yet (F12, Tony step): hash check not run");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
