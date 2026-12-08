// Checks a Muscle Map body (.glb) against the game's contract, so replacement bodies can be dropped in
// without touching the viewer, the game or the 50 muscle IDs.
//   node tools/muscle-map/check-model.js <male|female> path/to/Model.glb
// Reads only the glTF JSON chunk (no dependencies). Exit 1 if anything the game needs is missing.
const fs = require("fs"), path = require("path");
const MAP = require("../../learn/muscle-map/assets/3d/Muscle_Map_Asset_Map.json");

function gltfJson(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error("not a .glb (bad magic)");
  const len = b.readUInt32LE(12), type = b.readUInt32LE(16);
  if (type !== 0x4e4f534a) throw new Error("first chunk is not JSON");
  return JSON.parse(b.slice(20, 20 + len).toString("utf8"));
}

function check(model, file) {
  const problems = [], notes = [];
  const info = MAP.models[model];
  if (!info) return { problems: ["unknown model " + model], notes };
  const g = gltfJson(file);
  const nodes = g.nodes || [], byName = {};
  nodes.forEach((n, i) => { if (n.name) byName[n.name] = { n, i }; });
  const meshOf = (i, seen = new Set()) => {         // a node or any descendant has a mesh
    if (seen.has(i)) return false; seen.add(i);
    const n = nodes[i]; return n.mesh !== undefined || (n.children || []).some((c) => meshOf(c, seen));
  };
  // every target node named in the asset map: present, with geometry
  const want = Object.entries(info.nodes).filter(([, d]) => d.role === "target");
  const perTarget = {};
  for (const [name, d] of want) {
    const hit = byName[name];
    if (!hit) { problems.push(`missing node "${name}" (${d.targetId})`); continue; }
    if (!meshOf(hit.i)) problems.push(`node "${name}" has no mesh`);
    perTarget[d.targetId] = (perTarget[d.targetId] || 0) + 1;
  }
  for (const id of Object.keys(MAP.targets)) {
    if (!perTarget[id]) problems.push(`target "${id}" has no selectable geometry`);
    else if (perTarget[id] < 2) notes.push(`target "${id}" has only one side`);
  }
  // other named nodes the map relies on (context, hidden, appearance)
  for (const [name, d] of Object.entries(info.nodes)) if (d.role !== "target" && !byName[name]) notes.push(`map lists ${d.role || "node"} "${name}", not in the file`);
  // layers only refer to known targets
  for (const [lid, l] of Object.entries(MAP.layers)) for (const id of [].concat(l.showTargets || [], l.hideTargets || [])) if (!MAP.targets[id]) problems.push(`layer ${lid} names unknown target ${id}`);
  const up = (g.asset && g.asset.version) || "?";
  notes.unshift(`glTF ${up}, ${nodes.length} nodes, ${(g.meshes || []).length} meshes, ${fs.statSync(file).size} bytes`);
  return { problems, notes };
}

if (require.main === module) {
  const [model, file] = process.argv.slice(2);
  if (!model || !file) { console.log("usage: node tools/muscle-map/check-model.js <male|female> Model.glb"); process.exit(2); }
  const r = check(model, path.resolve(file));
  r.notes.forEach((n) => console.log("  note ", n));
  r.problems.forEach((p) => console.log("  FAIL ", p));
  console.log(r.problems.length ? `\n${r.problems.length} problem(s): not usable by the game yet.` : "\nOK: every muscle ID the game uses is present and selectable.");
  process.exit(r.problems.length ? 1 : 0);
}
module.exports = { check };
