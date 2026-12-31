// Applies the audit's proposals, exactly as previewed, to a copy of the site (or to this repo once Tony has approved them).
//   node tools/design/unslop/apply.mjs 01 04b 07 --root /tmp/copy      writes into /tmp/copy
//   node tools/design/unslop/apply.mjs 01 --root . --dry                only checks that it still fits
//   node tools/design/unslop/apply.mjs --list
// Each file in changes/ is one proposal. Every edit names the exact text it replaces, which must occur once, so a proposal
// that no longer fits the site stops with an error instead of landing in the wrong place. Order doesn't matter.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), DIR = join(HERE, "changes");
export async function load() {
  const out = {};
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".mjs")).sort()) {
    const m = (await import(pathToFileURL(join(DIR, f)).href)).default;
    for (const [v, ops] of Object.entries(m.variants)) out[m.id + (v === "only" ? "" : v)] = { id: m.id, variant: v, title: m.title, ops, file: f };
  }
  return out;
}
// read(path) gives a file's text or null; returns { path: new text } for every file the proposals touch
export function patch(changes, read) {
  const files = {}, get = (p) => { if (!(p in files)) files[p] = read(p); return files[p]; };
  for (const c of changes) for (const op of c.ops) {
    const at = `${c.id}${c.variant === "only" ? "" : c.variant}: ${op.file}`;
    if (op.create != null) { files[op.file] = op.create; continue; }
    const t = get(op.file);
    if (t == null) throw new Error(at + " doesn't exist");
    if (op.append != null) { files[op.file] = t.replace(/\n*$/, "\n") + op.append.replace(/^\n*/, "\n").replace(/\n*$/, "\n"); continue; }
    if (op.move) {                                    // cut everything from `move` up to (not including) `to`, and put it back before `before`
      for (const k of [op.move, op.to, op.before]) if (t.split(k).length !== 2) throw new Error(`${at}: a marker isn't there once: ${k.slice(0, 90)}`);
      const a = t.indexOf(op.move), b = t.indexOf(op.to), cut = t.slice(a, b), rest = t.slice(0, a) + t.slice(b);
      files[op.file] = rest.replace(op.before, () => cut + op.before); continue;
    }
    const n = t.split(op.find).length - 1;
    if (n !== (op.times || 1)) throw new Error(`${at}: found ${n} times, expected ${op.times || 1}: ${op.find.slice(0, 90)}`);
    files[op.file] = t.split(op.find).join(op.put);
  }
  return files;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), all = await load(), r = a.indexOf("--root"), root = r >= 0 ? resolve(a[r + 1]) : null, ids = a.filter((x, i) => !x.startsWith("--") && i !== r + 1 || (r < 0 && !x.startsWith("--")));
  if (a.includes("--list") || !ids.length) { for (const [k, c] of Object.entries(all)) console.log(k.padEnd(5), c.title, "·", [...new Set(c.ops.map((o) => o.file))].join(", ")); process.exit(0); }
  if (!root) throw new Error("Say where: --root <folder>");
  const missing = ids.filter((i) => !all[i]); if (missing.length) throw new Error("No such proposal: " + missing.join(", "));
  const files = patch(ids.map((i) => all[i]), (p) => existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null);
  for (const [p, t] of Object.entries(files)) { if (!a.includes("--dry")) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t); } console.log(a.includes("--dry") ? "fits" : "wrote", p); }
}
