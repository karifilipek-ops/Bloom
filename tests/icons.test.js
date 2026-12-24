// The tool icon family (assets/icons/*.svg, DESIGN.md "[Default] Tool icons") and its inline map (P12). No browser.
//   1. Every icon file added after the original set is drawn in the family's stroke form: a 0 0 992 992 box at
//      width/height 48, fill none, one 80-unit Dusk Ink (#4d5170) stroke with round caps and joins, no other colour,
//      no pixel art (shape-rendering) and no filled shape. The original files (traced filled paths) are pinned by name
//      and must still be there.
//   2. assets/js/line-icons.js and members.js's line-icons:embed block are what tools/build-line-icons.mjs makes from the
//      files (node tools/build-line-icons.mjs --check), the map holds exactly the family's files, and every entry draws
//      in currentColor only.
//   3. Mirrored pairs are exact mirrors across the box's centre line (x = 496): back.svg is next.svg flipped, so the two
//      read as one pair (Habits, P12 follow-up: back had a shaft, next was a bare chevron).
// Run: node tests/icons.test.js   (npm test)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), DIR = path.join(ROOT, "assets/icons");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// the set as it was before P12: traced filled paths (11) and two pixel-art files outside the family
const ORIGINAL = ["1rm", "diet", "fiber", "habit", "muscle", "protein", "strength", "supplement-check", "supplement-research", "tdee", "vo2", "weight", "workout"];
const PIXEL = ["supplement-check", "workout"];
const names = fs.readdirSync(DIR).filter((f) => f.endsWith(".svg")).map((f) => f.replace(/\.svg$/, "")).sort();

console.log("1. the icon files");
ORIGINAL.forEach((n) => ok(names.includes(n), n + ".svg (original set) is still there"));
const added = names.filter((n) => !ORIGINAL.includes(n));
console.log("  (" + added.length + " icon files added after the original set" + (added.length ? ": " + added.join(", ") : "") + ")");
const attr = (tag, a) => { const m = new RegExp("\\s" + a + '="([^"]*)"').exec(tag); return m ? m[1] : null; };
added.forEach((n) => {
  const src = fs.readFileSync(path.join(DIR, n + ".svg"), "utf8");
  const open = /<svg\b[^>]*>/.exec(src), root = open ? open[0] : "";
  ok(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(n), n + ".svg: a plain lowercase name");
  ok(attr(root, "viewBox") === "0 0 992 992" && attr(root, "width") === "48" && attr(root, "height") === "48",
    n + ".svg: the family's box (viewBox 0 0 992 992, 48 x 48; got " + attr(root, "viewBox") + ", " + attr(root, "width") + " x " + attr(root, "height") + ")");
  ok(attr(root, "fill") === "none" && attr(root, "stroke") === "#4d5170" && attr(root, "stroke-width") === "80" &&
    attr(root, "stroke-linecap") === "round" && attr(root, "stroke-linejoin") === "round",
    n + ".svg: fill none, one 80-unit #4d5170 stroke with round caps and joins on the root");
  const body = src.slice(root.length);
  const colours = [...src.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase()).filter((c) => c !== "#4d5170");
  ok(!colours.length && !/currentColor/i.test(src), n + ".svg: Dusk Ink is the only colour, baked in" + (colours.length ? " (also " + colours.join(", ") + ")" : ""));
  const widths = [...body.matchAll(/stroke-width="([^"]*)"/g)].map((m) => m[1]).filter((w) => w !== "80");
  const fills = [...body.matchAll(/\sfill="([^"]*)"/g)].map((m) => m[1]).filter((f) => f !== "none");
  ok(!widths.length && !fills.length && !/stroke-(linecap|linejoin)="(?!round)/.test(body),
    n + ".svg: no element changes the stroke weight, caps or joins, or fills a shape" + (widths.length || fills.length ? " (" + widths.concat(fills).join(", ") + ")" : ""));
  ok(!/shape-rendering|<rect[^>]*\swidth="1"/.test(src) && !/<(image|text|style|script)\b/.test(src), n + ".svg: line art only (no pixel geometry, image, text, style or script)");
});

console.log("2. the inline map");
const r = spawnSync(process.execPath, [path.join(ROOT, "tools/build-line-icons.mjs"), "--check"], { cwd: ROOT, encoding: "utf8" });
ok(r.status === 0, "line-icons.js and members.js's embed block are up to date with the files (" + (r.stdout || r.stderr || "").trim().split("\n").pop() + ")");
const ctx = { window: {} };
try { vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/js/line-icons.js"), "utf8"), ctx); } catch (e) { ok(false, "line-icons.js runs: " + e.message); }
const map = ctx.window.BMLineIcons || {};
const family = names.filter((n) => !PIXEL.includes(n));
ok(JSON.stringify(Object.keys(map).sort()) === JSON.stringify(family), "the map holds exactly the family's " + family.length + " files (" + Object.keys(map).length + " entries)");
const stray = Object.keys(map).filter((k) => /#[0-9a-fA-F]{3,8}\b/.test(map[k]) || !/currentColor/.test(map[k]));
ok(!stray.length, "every entry draws in currentColor only" + (stray.length ? " (not: " + stray.join(", ") + ")" : ""));
const mjs = fs.readFileSync(path.join(ROOT, "assets/js/members.js"), "utf8");
ok(/function lic\(name, size, cls\)/.test(mjs) && /\blic: lic\b/.test(mjs) && /viewBox="0 0 992 992"/.test(mjs), "members.js draws them with BMMembers.lic(name, size, cls) on the 992 box");

console.log("3. mirrored pairs");
// the geometry of a stroke-family file: its paths' d values as absolute numbers (M/L/H/V pairs only, which is all these use)
const pathsOf = (n) => { const src = fs.readFileSync(path.join(DIR, n + ".svg"), "utf8"); return [...src.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]); };
const pts = (d) => (/^[ML0-9 .,-]+$/.test(d) ? d.replace(/[ML]/g, " ").trim().split(/[\s,]+/).map(Number) : null);
for (const [a, b] of [["back", "next"]]) {
  const pa = pathsOf(a).map(pts), pb = pathsOf(b).map(pts);
  const flip = (p) => p && p.map((v, i) => (i % 2 ? v : 992 - v));
  const same = pa.length === pb.length && pa.length > 0 && pa.every((p, i) => p && pb[i] && JSON.stringify(flip(p)) === JSON.stringify(pb[i]));
  ok(same, a + ".svg is " + b + ".svg mirrored across x = 496 (" + pathsOf(a).join(" / ") + " vs " + pathsOf(b).join(" / ") + ")");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
